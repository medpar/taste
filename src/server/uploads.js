/**
 * What a shared project's cloud copy needs to draw screens but cannot make
 * itself: the stylesheets, fonts and images screens load, and JSX screens,
 * which only this computer can bundle. They go up as files the cloud serves
 * as they are; each one goes again only when it changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { assetFiles, fileSha } from '../core/share.js';
import { scan } from '../core/project.js';
import { sha1 } from '../core/util.js';

/** Every JSX screen of the project, as `page/file` ids. */
export function jsxScreens(project) {
  const dir = path.join(project.root, 'pages');
  let pages;
  try {
    pages = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const page of pages) {
    let files = [];
    try {
      files = fs.readdirSync(path.join(dir, page));
    } catch {}
    for (const f of files) if (/\.(jsx|tsx)$/.test(f)) out.push(`${page}/${f}`);
  }
  return out;
}

/**
 * What went up last is in `host.share.assets` by sha: the stylesheets, fonts
 * and images screens load and the thumbnails taken here (unless `onlySnaps`),
 * then the JSX screens named (all of them when `ids` is null), as
 * `[{path, data, sha}]` of those that changed.
 */
export async function changedAssets(host, ids, onlySnaps = false) {
  const out = [];
  const seen = new Set();
  const add = (rel, buf, sha = sha1(buf)) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    if (host.share.assets[rel] !== sha) out.push({ path: rel, data: buf, sha });
  };
  if (!onlySnaps) {
    // `assetFiles` already includes `.cache/shots/*.webp`; check cached sha before reading bytes.
    for (const [rel, abs] of assetFiles(host.ctx.project)) {
      if (seen.has(rel)) continue;
      let sha;
      try {
        sha = fileSha(abs);
      } catch {
        continue;
      }
      seen.add(rel);
      if (host.share.assets[rel] !== sha) out.push({ path: rel, data: fs.readFileSync(abs), sha });
    }
  }
  const list = ids ?? jsxScreens(host.ctx.project);
  const base = list.length ? await host.frameBase() : null;
  if (base) {
    // Share fetched URLs (e.g. /vendor/*) across screens so React chunks are fetched once, not N times.
    const fetched = new Set();
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const id = list[next++];
        await snapshot(base, id, add, fetched);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, list.length) }, worker));
  }
  return out;
}

/** A JSX screen as this canvas serves it, with its bundle and React, for the cloud to serve as is. */
async function snapshot(base, id, add, fetched) {
  const get = async (p) => {
    const r = await fetch(base + p, { signal: AbortSignal.timeout(60000) }).catch(() => null);
    return r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
  };
  const doc = await get(`/frame/${encodeURI(id)}`);
  if (!doc) return;
  add(`taste/.cache/cloud/frame/${id}`, doc);
  const send = async (at, query = '') => {
    if (fetched.has(at + query)) return;
    fetched.add(at + query);
    const body = await get(at + query);
    if (!body) return;
    add(`taste/.cache/cloud${decodeURI(at)}`, body);
    // React comes in pieces that import each other: a screen without all of them stays blank.
    if (at.startsWith('/vendor/')) for (const m of body.toString('utf8').matchAll(/(?:from|import)\s*\(?["']\.\/([\w.-]+\.js)["']/g)) await send(`/vendor/${m[1]}`);
  };
  for (const m of doc.toString('utf8').matchAll(/["'](\/(?:frame-js|vendor)\/[^"'?\s]+)(\?[^"'\s]*)?["']/g)) await send(m[1], m[2]);
}

const BUILT = /^taste\/\.cache\/cloud\/(?:frame\/(.+)|frame-js\/(.+)\.(?:js|css))$/;
const SHOT = /^taste\/\.cache\/shots\/.+\.webp$/;

/** What the cloud copy still holds (`assets`, by path) and nothing uses: bundles of screens the project no longer has, thumbnails no longer here. */
export function leftovers(project, assets) {
  const ids = new Set(scan(project).flatMap((p) => p.items.map((it) => it.id)));
  if (!ids.size) return [];
  return Object.keys(assets).filter((rel) => {
    if (SHOT.test(rel)) return !fs.existsSync(path.join(project.repo, rel));
    const m = BUILT.exec(rel);
    return !!m && !ids.has(m[1] || m[2]);
  });
}
