/**
 * Who may open a shared project. By default anyone with a link, as the link
 * says. Its owner can make it "invited only": then a link opens it only for
 * people signed in with an email the owner added, each with what they may do
 * (edit or comment). Every change goes to the accounts index too, so each
 * person sees the project under Shared with you.
 */

import crypto from 'node:crypto';
import { sendInvite } from './invite.js';

const ROLES = new Set(['edit', 'comment']);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The signed-in person the Worker vouched for, or null. */
export function userIn(request) {
  try {
    return JSON.parse(decodeURIComponent(request.headers.get('x-taste-user') || '')) || null;
  } catch {
    return null;
  }
}

export const accessOf = (room) => ({ mode: 'link', members: {}, ...(room.meta('access') || {}) });

/** What `role` (from the link's key) may do for this request: `{role}`, or `{need}` when it may not open. */
export function gate(room, request, role) {
  const user = userIn(request);
  if (role === 'owner') return { role, user };
  const a = accessOf(room);
  if (a.mode !== 'invited') return { role, user };
  if (!user) return { need: 'signin' };
  const about = room.meta('about') || {};
  const mine = user.email === about.ownerEmail ? 'edit' : a.members[user.email];
  return mine ? { role: mine, user } : { need: 'invite', email: user.email };
}

/** A key for a link, or for the room's screens. */
export const newKey = () => crypto.randomBytes(24).toString('base64url').replace(/[-_]/g, 'x').slice(0, 24);

/** The key of the room's screens on their own address: it shows them, and nothing else. */
export function screensKey(room) {
  let key = room.meta('screens');
  if (!key) room.setMeta('screens', (key = newKey()));
  return key;
}

/** After someone lost their access: what their browser still holds stops showing screens. */
export function turnScreens(room) {
  if (room.meta('screens')) room.setMeta('screens', newKey());
  room.peers.broadcast({ type: 'change' });
}

/** The room's settings and its people, with the names of those who signed in. */
export async function accessView(room) {
  const a = accessOf(room);
  const emails = Object.keys(a.members);
  const known = emails.length ? await room.env.ACCOUNTS.get(room.env.ACCOUNTS.idFromName('accounts')).names(emails) : {};
  return { mode: a.mode, members: emails.map((email) => ({ email, role: a.members[email], ...(known[email] || {}) })) };
}

/**
 * PUT /sync/access from the owner's Taste: `{mode, add: [{email, role}], remove: [email]}`.
 * Each email that was not on the list gets the invitation by mail; the answer
 * says in `mail` how that went: `[{email, ok, reason?}]`.
 */
export async function setAccess(room, b = {}, origin = '') {
  const a = accessOf(room);
  const before = JSON.stringify([a.mode, Object.keys(a.members)]);
  const fresh = [];
  if (b.mode === 'link' || b.mode === 'invited') a.mode = b.mode;
  for (const m of Array.isArray(b.add) ? b.add.slice(0, 100) : []) {
    const email = String(m?.email || '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 200) throw Object.assign(new Error(`"${email}" is not an email address.`), { status: 400 });
    if (!a.members[email]) fresh.push(email);
    a.members[email] = ROLES.has(m.role) ? m.role : 'comment';
  }
  for (const e of Array.isArray(b.remove) ? b.remove : []) delete a.members[String(e).toLowerCase()];
  room.setMeta('access', a);
  const [mode, had] = JSON.parse(before);
  if ((a.mode === 'invited' && mode !== 'invited') || had.some((e) => !a.members[e])) turnScreens(room);
  await index(room);
  const view = await accessView(room);
  const about = room.meta('about') || {};
  const keys = room.meta('keys') || {};
  if (origin && a.mode === 'invited' && fresh.length && about.room) {
    view.mail = await Promise.all(fresh.map(async (email) => {
      const role = a.members[email];
      const r = await sendInvite(room.env, { to: email, role, project: about.name, owner: about.owner, link: `/s/${about.room}${keys[role]}/`, origin });
      return { email, ...r };
    }));
  }
  return view;
}

/** Tells the accounts index who may open this room, and with which link. */
export async function index(room) {
  const about = room.meta('about') || {};
  const keys = room.meta('keys');
  if (!about.room || !keys || !room.env.ACCOUNTS) return;
  const link = (role) => `/s/${about.room}${keys[role]}/`;
  const rows = Object.entries(accessOf(room).members).map(([email, role]) => ({ email, role, link: link(role) }));
  if (about.ownerEmail) rows.push({ email: about.ownerEmail, role: 'owner', link: link('edit') });
  await room.env.ACCOUNTS.get(room.env.ACCOUNTS.idFromName('accounts')).index(about.room, { name: about.name, owner: about.owner, rows, open: accessOf(room).mode === 'link' });
}
