import { TasteError } from './util.js';

/**
 * Talks to a relay (Taste's `cloud/` Worker) for a shared project: makes and
 * removes its room, and moves files in and out of the cloud copy. `share` is
 * what core/share.js keeps: `{relay, room, keys}`.
 */

const base = (share, role = 'owner') => `${share.relay}/s/${share.room}${share.keys[role]}`;

/** The links to give people, by what they may do. */
export const links = (share) => ({ edit: `${base(share, 'edit')}/`, comment: `${base(share, 'comment')}/` });

/** Where a canvas listens for the people in the room; `host` for the owner's Taste itself. */
export const socketUrl = (share, host = false) => `${base(share).replace(/^http/, 'ws')}/ws${host ? '?host=1' : ''}`;

async function call(url, opts = {}, what = 'The relay') {
  let r;
  try {
    r = await fetch(url, { ...opts, signal: AbortSignal.timeout(opts.timeout || 30000) });
  } catch (e) {
    throw new TasteError(`${what} did not answer: ${e.cause?.code || e.message}.`);
  }
  if (!r.ok) throw Object.assign(new TasteError((await r.text().catch(() => '')).slice(0, 200) || `${what} answered ${r.status}.`), { status: r.status });
  return r;
}

/**
 * A new room for a project. Signed in (`account` from core/account.js), it is
 * yours on the account's relay; else `cloud` is `{relay, key, name}` from
 * ~/.taste/cloud.json, the relay's own key. A `private` room is the cloud
 * copy of a project nobody else was given: only its owner can open it.
 */
export async function createRoom(cloud, name, account, { private: only = false } = {}) {
  const relay = account ? account.relay : cloud.relay;
  const auth = account ? account.token : cloud.key;
  if (!relay || !auth) throw new TasteError('Sign in first (Settings › Account), or give Taste your relay’s address and key.');
  const r = await call(`${relay}/rooms`, { method: 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, owner: cloud.name, private: only }) });
  const { room, keys } = await r.json();
  return { relay, room, keys, base: {}, assets: {}, ...(only ? { private: true } : {}) };
}

/** Who may open the shared project: `{mode: 'link' | 'invited', members: [{email, role, name?}]}`. */
export const getAccess = async (share) => (await call(`${base(share)}/sync/access`)).json();

/** Changes it: `{mode?, add?: [{email, role}], remove?: [email]}`. */
export const setAccess = async (share, patch) => (await call(`${base(share)}/sync/access`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) })).json();

export const manifest = async (share) => (await call(`${base(share)}/sync/manifest`)).json();

/** A file of the cloud copy, or null when it is not there. */
export async function getFile(share, rel) {
  try {
    return Buffer.from(await (await call(`${base(share)}/sync/file?path=${encodeURIComponent(rel)}`)).arrayBuffer());
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export const putFile = (share, rel, buf) => call(`${base(share)}/sync/file?path=${encodeURIComponent(rel)}`, { method: 'PUT', body: buf, timeout: 120000 });
export const deleteFile = (share, rel) => call(`${base(share)}/sync/file?path=${encodeURIComponent(rel)}`, { method: 'DELETE' });

/** Tells the room an upload is complete, so the people in it see the changes at once. */
export const uploaded = (share) => call(`${base(share)}/sync/done`, { method: 'POST' });

/** New links for `roles` (edit, comment): the old ones stop working. */
export async function newKeys(share, roles) {
  const { keys } = await (await call(`${base(share)}/sync/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ roles }) })).json();
  return { ...share, keys };
}

/** Deletes the cloud copy: its files, comments and links. */
export const removeRoom = (share) => call(`${base(share)}/sync/room`, { method: 'DELETE' });
