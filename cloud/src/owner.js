import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from './memfs.js';
import { bodyOf } from './body.js';
import { accessView, index, newKey, setAccess, turnScreens } from './members.js';
import { ROLES } from './roles.js';
import { announce } from '../../src/server/watch.js';

const json = (obj, status = 200) => Response.json(obj, { status, headers: { 'cache-control': 'no-store' } });
const text = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

/**
 * What the owner's Taste may ask of its room: files in and out, new links, a
 * new name, the room's removal. Files travel the fast way on the socket the
 * owner's Taste keeps open, in batches, instead of one request a file. Up, `{t: 'put', id, files: [{path, data | null, base?}]}`, answered by
 * `{t: 'ack', id, conflicts}` once the room has written them all and told
 * everyone looking, and `{t: 'manifest', id}`, answered with what the room
 * holds. Down, the `files` message carries the bytes of small files, so the
 * owner's Taste does not have to ask for them.
 */

/** Files at most this big travel inside a message; bigger ones are fetched. */
export const INLINE = 256 << 10;
/** The biggest file that comes by HTTP: a room has 128 MB of memory for everything. */
const FILE = 64 << 20;

export const safeRel = (rel) => typeof rel === 'string' && !!rel && !rel.startsWith('/') && !rel.split('/').some((s) => s === '..' || s === '') && rel.length < 400;

/**
 * Writes a batch from the owner's Taste. A file sent with `base` (the bytes it
 * last saw here, as a sha) is written only if the room still holds those:
 * otherwise it comes back as a conflict, with what the room holds, for the
 * owner's Taste to merge.
 */
export function applyPut(room, m) {
  const conflicts = [];
  const files = Array.isArray(m.files) ? m.files : [];
  room.writer = 'owner';
  try {
    for (const f of files) {
      if (!safeRel(f.path)) continue;
      const abs = `${room.repo}/${f.path}`;
      if (f.base !== undefined) {
        const now = room.store.sha(abs);
        if (now !== f.base) {
          conflicts.push({ path: f.path, data: now && existsSync(abs) ? readFileSync(abs).toString('base64') : null });
          continue;
        }
      }
      if (f.data == null) rmSync(abs, { force: true });
      else writeFileSync(abs, Buffer.from(f.data, 'base64'));
    }
  } finally {
    room.writer = 'people';
  }
  if (!m.more) uploadDone(room);
  return { t: 'ack', id: m.id, conflicts };
}

/** What the room holds, as the owner's Taste compares it with its files. */
export function manifestMessage(room, m) {
  const files = Object.fromEntries([...room.store.index].map(([rel, f]) => [rel, f.sha]));
  return { t: 'manifest', id: m.id, files, about: room.meta('about') };
}

/** The `files` message for the owner's Taste: the paths, and the bytes of the small ones. */
export function filesMessage(room, rels) {
  const data = {};
  let total = 0;
  for (const rel of rels) {
    const abs = `${room.repo}/${rel}`;
    if (!existsSync(abs)) {
      data[rel] = null;
      continue;
    }
    const size = statSync(abs).size;
    if (size > INLINE || total + size > 4 * INLINE) continue;
    total += size;
    data[rel] = readFileSync(abs).toString('base64');
  }
  return { t: 'files', files: rels, data };
}

/** /sync/…: the owner's Taste over HTTP, for big files and what is not a file. */
export async function ownerHttp(room, request, rest, url) {
  const rel = url.searchParams.get('path') || '';
  if (rest === '/sync/manifest') return json(manifestMessage(room, {}));
  if (rest === '/sync/file' && !safeRel(rel)) return text('Bad path.', 400);
  const abs = `${room.repo}/${rel}`;
  if (rest === '/sync/file' && request.method === 'GET') return room.bytes(abs);
  try {
    const body = rest === '/sync/file' && request.method === 'PUT' ? await bodyOf(request, FILE) : null;
    // Set once the body is here: what people write meanwhile is theirs, not the owner's.
    room.writer = 'owner';
    if (body) writeFileSync(abs, body);
    else if (rest === '/sync/file' && request.method === 'DELETE') rmSync(abs, { force: true });
    else if (rest === '/sync/done') return json(uploadDone(room));
    else if (rest === '/sync/keys') return json(await rotate(room, await request.json()));
    else if (rest === '/sync/access' && request.method === 'GET') return json(await accessView(room));
    else if (rest === '/sync/access' && request.method === 'PUT') return json(await setAccess(room, await request.json(), url.origin));
    else if (rest === '/sync/room' && request.method === 'DELETE') return json(await destroy(room));
    else return text('Not found', 404);
  } catch (e) {
    return text(e.message, e.status || 500);
  } finally {
    room.writer = 'people';
  }
  return json({ ok: true });
}

/** Tells everyone looking what the owner's Taste just wrote. */
export function uploadDone(room) {
  const names = [...room.uploaded];
  room.uploaded.clear();
  // With nobody looking there is no one to tell, and the project is read when someone comes.
  const t = names.length && (room.taste || room.peers.watched) ? room.project() : null;
  if (t) {
    if (names.some((n) => n.endsWith('/taste/taste.json'))) t.reload();
    announce(t, names);
  }
  return { ok: true, announced: names.length };
}

/** The project's name, as the owner's Taste has it now. */
export async function rename(room, name) {
  const about = room.meta('about');
  name = String(name || '').trim().slice(0, 80);
  if (!about || !name || about.name === name) return;
  room.setMeta('about', { ...about, name });
  await index(room);
}

/** New links for some roles: the old ones stop working, and people on them are let go. */
async function rotate(room, { roles = [] }) {
  const keys = room.meta('keys');
  for (const r of roles) if (r !== 'owner' && ROLES.includes(r)) keys[r] = newKey();
  room.setMeta('keys', keys);
  room.peers.letGo(roles);
  turnScreens(room);
  await index(room);
  return { keys };
}

async function destroy(room) {
  room.peers.letGo(ROLES);
  const about = room.meta('about');
  if (about?.room) await room.env.ACCOUNTS?.get(room.env.ACCOUNTS.idFromName('accounts')).index(about.room, { rows: [] });
  await room.store.destroy();
  room.taste = null;
  room._tokensCss = null;
  return { ok: true };
}
