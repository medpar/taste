/**
 * What a shared project's cloud copy needs to draw screens but cannot make
 * itself: the stylesheets, fonts and images screens load, and JSX screens,
 * which only this computer can bundle. They go up as files the cloud serves
 * as they are; each one goes again only when it changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { assetFiles } from '../core/share.js';
import { sha1 } from '../core/util.js';

/** The thumbnails the canvas here took, for the cloud copy's zoomed-out view: `[rel, abs]`. */
function thumbnails(project) {
  const dir = path.join(project.root, '.cache', 'shots');
  let names = [];
  try {
    names = fs.readdirSync(dir, { recursive: true });
  } catch {}
  return names.filter((n) => String(n).endsWith('.webp')).map((n) => {
    const abs = path.join(dir, String(n));
    return [path.relative(project.repo, abs).split(path.sep).join('/'), abs];
  });
}

/** Every JSX screen of the project, as `page/file` ids. */
export function jsxScreens(project) {
  const dir = path.join(project.root, 'pages');
  const out = [];
  for (const page of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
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
 * `[{path, data}]` of those that changed.
 */
export async function changedAssets(host, ids, onlySnaps = false) {
  const out = [];
  const add = (rel, buf) => host.share.assets[rel] !== sha1(buf) && out.push({ path: rel, data: buf });
  if (!onlySnaps) for (const [rel, abs] of assetFiles(host.ctx.project)) add(rel, fs.readFileSync(abs));
  if (!onlySnaps) for (const [rel, abs] of thumbnails(host.ctx.project)) add(rel, fs.readFileSync(abs));
  const base = (ids ?? jsxScreens(host.ctx.project)).length ? await host.frameBase() : null;
  if (base) for (const id of ids ?? jsxScreens(host.ctx.project)) await snapshot(base, id, add);
  return out;
}

/** A JSX screen as this canvas serves it, with its bundle and React, for the cloud to serve as is. */
async function snapshot(base, id, add) {
  const get = async (p) => {
    const r = await fetch(base + p, { signal: AbortSignal.timeout(60000) }).catch(() => null);
    return r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
  };
  const doc = await get(`/frame/${encodeURI(id)}`);
  if (!doc) return;
  add(`taste/.cache/cloud/frame/${id}`, doc);
  for (const m of doc.toString('utf8').matchAll(/["'](\/(?:frame-js|vendor)\/[^"'?\s]+)(\?[^"'\s]*)?["']/g)) {
    const body = await get(m[1] + (m[2] || ''));
    if (body) add(`taste/.cache/cloud${decodeURI(m[1])}`, body);
  }
}
