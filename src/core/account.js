import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './project.js';
import { readSharesAll } from './share.js';
import { TasteError, readJSON, writeJSON } from './util.js';

/**
 * Your Taste account, on the relay you share through. You sign in with a
 * code sent to your email (Cloudflare Access sends it); then you share as
 * yourself, see the projects shared with you on any computer, and invite
 * people by email. The session is in ~/.taste/account.json, which only your
 * user can read. Nothing about it goes into a project.
 */

const file = () => path.join(HOME, 'account.json');
const LOGIN_TIME = 15 * 60e3;

/** `{relay, token, id, email, name, color, pic}`, or null when signed out. */
export function readAccount() {
  const a = readJSON(file(), {}) || {};
  return typeof a.token === 'string' && typeof a.relay === 'string' && a.token && a.relay ? a : null;
}

function writeAccount(a) {
  writeJSON(file(), a);
  try {
    fs.chmodSync(file(), 0o600);
  } catch {}
}

const clearAccount = () => fs.rmSync(file(), { force: true });

/** What a page may know of the account: all but the session. */
export const publicAccount = (a = readAccount()) => (a ? { relay: a.relay, email: a.email, name: a.name, color: a.color, pic: a.pic ? a.relay + a.pic : null, owner: a.owner === true, copies: copiesOn(a) } : null);

/**
 * Whether Taste keeps a private cloud copy of every project on the account's
 * relay. On by default when the relay lets you share (it is yours); off on a
 * relay you were only invited to.
 */
export const copiesOn = (a = readAccount()) => !!a && (typeof a.copies === 'boolean' ? a.copies : a.owner === true);

export function setCopies(on) {
  const a = readAccount();
  if (!a) throw new TasteError('Sign in first.');
  writeAccount({ ...a, copies: !!on });
  return publicAccount();
}

/** A relay address as Taste keeps it: no trailing slash, http(s) only. */
export function relayUrl(relay) {
  const r = String(relay || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+$/.test(r)) throw new TasteError(r ? `"${r}" is not the address of a relay.` : 'Give Taste the address of your relay first.');
  return r;
}

async function call(a, p, opts = {}) {
  let r;
  try {
    r = await fetch(a.relay + p, { ...opts, headers: { authorization: `Bearer ${a.token}`, ...(opts.headers || {}) }, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new TasteError(`The relay did not answer: ${e.cause?.code || e.message}.`);
  }
  if (r.status === 401) {
    // The session ended on the relay (signed out elsewhere, or unused for months).
    clearAccount();
    throw new TasteError('You were signed out. Sign in again in Settings.');
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new TasteError(body.error || `The relay answered ${r.status}.`);
  return body;
}

const need = () => {
  const a = readAccount();
  if (!a) throw new TasteError('Sign in first, in Settings › Account.');
  return a;
};

// Sign-ins started here and not finished yet: state → relay.
const pending = new Map();

/** Where to send the browser to sign in; it comes back to `back` with the session. */
export function loginUrl(relay, back) {
  const r = relayUrl(relay);
  const state = crypto.randomBytes(16).toString('hex');
  for (const [s, p] of pending) if (Date.now() - p.at > LOGIN_TIME) pending.delete(s);
  pending.set(state, { relay: r, at: Date.now() });
  return `${r}/auth?to=${encodeURIComponent(back)}&state=${state}`;
}

/** The browser came back with a session: check it was asked for here, keep it, and return who signed in. */
export async function finishLogin(state, token) {
  const p = pending.get(String(state || ''));
  if (!p || Date.now() - p.at > LOGIN_TIME) throw new TasteError('This sign-in was not started here, or took too long. Start it again from Taste.');
  if (!/^[A-Za-z0-9]{40}$/.test(String(token || ''))) throw new TasteError('The relay sent no session.');
  pending.delete(state);
  const me = await call({ relay: p.relay, token }, '/account');
  writeAccount({ relay: p.relay, token, ...me });
  return publicAccount();
}

/** The profile as the relay has it now. */
export async function refreshAccount() {
  const a = need();
  const me = await call(a, '/account');
  writeAccount({ ...a, ...me });
  return publicAccount();
}

export async function updateAccount({ name, color }) {
  const a = need();
  const me = await call(a, '/account', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, color }) });
  writeAccount({ ...a, ...me });
  return publicAccount();
}

/** A new picture (`buf` of `type` png, jpeg or webp), or none with `buf` null. */
export async function setPicture(buf, type) {
  const a = need();
  const me = buf ? await call(a, '/account/picture', { method: 'PUT', headers: { 'content-type': type }, body: buf }) : await call(a, '/account/picture', { method: 'DELETE' });
  writeAccount({ ...a, ...me });
  return publicAccount();
}

export async function signOut() {
  const a = readAccount();
  if (!a) return;
  try {
    await call(a, '/account/out', { method: 'POST' });
  } catch {}
  clearAccount();
}

/** The shared projects you own or were invited to: `{room, role, name, owner, url}`. */
export async function sharedRooms() {
  const a = need();
  const { rooms } = await call(a, '/account/rooms');
  // The cloud copies of projects on this computer are in Your designs already.
  const here = new Set(Object.values(readSharesAll()).filter((s) => s?.private && s.relay === a.relay).map((s) => s.room));
  return rooms.filter((r) => !here.has(r.room)).map((r) => ({ room: r.room, role: r.role, name: r.name, owner: r.owner, url: a.relay + r.link, people: r.people || 0, open: !!r.open }));
}
