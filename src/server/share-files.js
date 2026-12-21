import fs from 'node:fs';
import { listComments } from '../core/comments.js';
import { getFile, putFile } from '../core/relay.js';
import { fileSha, isComment, isScreen, mergeComment } from '../core/share.js';
import { keepVersion } from '../core/versions.js';
import { sha1, writeFile } from '../core/util.js';
import { INLINE } from './channel.js';

/**
 * Files between this computer and a project's cloud copy, for a Host
 * (share.js): sending them up, bringing them down, and what happens when a
 * file changed on both sides. `host.share.base` holds, by path, the sha both
 * sides last agreed on.
 */

/**
 * Sends files as they are here (or their removal), and `assets` as given.
 * With `check`, a file goes only if the cloud still holds what this computer
 * last saw there; one that changed there meanwhile is resolved.
 */
export async function upload(host, rels, assets = [], check = true) {
  const items = [];
  for (const rel of new Set(rels)) {
    let data = null;
    try {
      data = fs.readFileSync(host.abs(rel));
    } catch {}
    const sha = data ? sha1(data) : null;
    if ((host.share.base[rel] ?? null) === sha) continue;
    items.push({ path: rel, data, sha, ...(check ? { base: host.share.base[rel] ?? null } : {}) });
  }
  const all = [...items, ...assets];
  if (!all.length) return 0;
  // Big files go over HTTP in parallel (up to 4); the rest in pipelined socket batches.
  const large = all.filter((f) => f.data && f.data.length > INLINE);
  if (large.length) {
    let next = 0;
    const worker = async () => {
      while (next < large.length) {
        const f = large[next++];
        await putFile(host.share, f.path, f.data);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, large.length) }, worker));
  }
  const small = all.filter((f) => !(f.data && f.data.length > INLINE));
  const conflicts = await host.ch.put(small);
  const lost = new Set(conflicts.map((c) => c.path));
  for (const f of items) {
    if (lost.has(f.path)) continue;
    if (f.sha) host.share.base[f.path] = f.sha;
    else delete host.share.base[f.path];
  }
  for (const f of assets) host.share.assets[f.path] = f.sha || sha1(f.data);
  for (const c of conflicts) await resolve(host, c.path, c.data);
  return all.length;
}

/** Sends one file as it is here, whatever the cloud holds. */
export function put(host, rel) {
  return upload(host, [rel], [], false);
}

/** Brings a file down from the cloud copy (`theirs`, or fetched), unless it also changed here: then both are kept. */
export async function take(host, rel, theirs) {
  if (theirs === undefined) theirs = await getFile(host.share, rel);
  const abs = host.abs(rel);
  const mine = fs.existsSync(abs) ? fileSha(abs) : null;
  if (mine !== (host.share.base[rel] ?? null)) return resolve(host, rel, theirs);
  if (!theirs) return void drop(host, rel);
  if (mine !== sha1(theirs)) writeFile(abs, theirs);
  host.share.base[rel] = sha1(theirs);
}

export function drop(host, rel) {
  fs.rmSync(host.abs(rel), { force: true });
  delete host.share.base[rel];
}

/**
 * A file changed here and there. A comment is merged; two comments that took
 * one number keep both, the cloud's under the next free number. Anything
 * else keeps the copy here, and a screen keeps the cloud's in its history.
 */
export async function resolve(host, rel, theirs) {
  const abs = host.abs(rel);
  const here = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
  if (!here && !theirs) return void delete host.share.base[rel];
  if (!here) return void (writeFile(abs, theirs), (host.share.base[rel] = sha1(theirs)));
  if (theirs && isComment(rel)) {
    const a = JSON.parse(here.toString('utf8'));
    const b = JSON.parse(theirs.toString('utf8'));
    const merged = mergeComment(a, b);
    if (merged) {
      writeFile(abs, JSON.stringify(merged, null, 2) + '\n');
      return put(host, rel);
    }
    const n = listComments(host.ctx.project).reduce((m, c) => Math.max(m, c.n), 0) + 1;
    const moved = `taste/comments/c${n}.json`;
    writeFile(host.abs(moved), JSON.stringify({ ...b, id: `c${n}`, n }, null, 2) + '\n');
    delete host.share.base[rel];
    return (await put(host, rel)) + (await put(host, moved));
  }
  if (theirs && isScreen(rel)) {
    const [, , page, file] = rel.split('/');
    keepVersion(host.ctx.project, `${page}/${file}`, theirs.toString('utf8'));
  }
  delete host.share.base[rel];
  return put(host, rel);
}
