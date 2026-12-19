/**
 * What a shared project's cloud copy needs to draw screens but cannot make
 * itself: the stylesheets, fonts and images screens load, and JSX screens,
 * which only this computer can bundle. Uploaded as files the cloud serves as
 * they are; each one goes again only when it changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { putFile } from '../core/relay.js';
import { assetFiles } from '../core/share.js';
import { sha1 } from '../core/util.js';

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

/** Uploads one file unless the cloud already holds these bytes. Returns 1 when it went. */
export async function putAsset(host, rel, buf) {
  const sha = sha1(buf);
  if (host.share.assets[rel] === sha) return 0;
  await putFile(host.share, rel, buf);
  host.share.assets[rel] = sha;
  return 1;
}

/** Uploads changed assets and the JSX screens named (all of them when `ids` is null). */
export async function pushAssets(host, ids, onlySnaps = false) {
  let n = 0;
  if (!onlySnaps) for (const [rel, abs] of assetFiles(host.ctx.project)) n += await putAsset(host, rel, fs.readFileSync(abs));
  for (const id of ids ?? jsxScreens(host.ctx.project)) n += await snapshot(host, id);
  return n;
}

/** A JSX screen as this canvas serves it, with its bundle and React, for the cloud to serve as is. */
async function snapshot(host, id) {
  const get = async (p) => {
    const r = await fetch(host.ctx.url + p, { signal: AbortSignal.timeout(60000) }).catch(() => null);
    return r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
  };
  const doc = await get(`/frame/${encodeURI(id)}`);
  if (!doc) return 0;
  let n = await putAsset(host, `taste/.cache/cloud/frame/${id}`, doc);
  for (const m of doc.toString('utf8').matchAll(/["'](\/(?:frame-js|vendor)\/[^"'?\s]+)(\?[^"'\s]*)?["']/g)) {
    const body = await get(m[1] + (m[2] || ''));
    if (body) n += await putAsset(host, `taste/.cache/cloud${decodeURI(m[1])}`, body);
  }
  return n;
}
