import fs from 'node:fs';
import path from 'node:path';
import { HOME, kindOf } from './project.js';
import { isInside, readJSON, sha1, writeJSON } from './util.js';

/**
 * Sharing a project: a cloud copy of its taste/ folder on a relay you deploy
 * (the `cloud/` folder of Taste), kept in step with the files here while its
 * canvas runs. Nothing about sharing goes into the project: the relay's
 * address and key are in ~/.taste/cloud.json, and each shared project's room,
 * links and last synced state in ~/.taste/shares.json.
 */

const cloudFile = () => path.join(HOME, 'cloud.json');
const sharesFile = () => path.join(HOME, 'shares.json');
const ASSET = /\.(css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico)$/i;
const BIG = 8 << 20;

/** Both files hold keys: only this account reads them. */
const private_ = (file) => {
  try {
    fs.chmodSync(file, 0o600);
  } catch {}
};

/** The relay this computer shares through, and the name others see: `{relay, key, name}`. */
export function readCloud() {
  const c = readJSON(cloudFile(), {}) || {};
  return { relay: typeof c.relay === 'string' ? c.relay.replace(/\/+$/, '') : '', key: typeof c.key === 'string' ? c.key : '', name: typeof c.name === 'string' ? c.name : '' };
}

export function writeCloud(patch) {
  const next = { ...readCloud(), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => typeof v === 'string')) };
  next.relay = next.relay.trim().replace(/\/+$/, '');
  if (next.relay && !/^https?:\/\/[^\s/]+/.test(next.relay)) throw new Error(`"${next.relay}" is not a web address.`);
  writeJSON(cloudFile(), next);
  private_(cloudFile());
  return next;
}

/** A shared project's `{relay, room, keys, base, assets}`, or null when it is not shared. */
export function readShare(repo) {
  const all = readJSON(sharesFile(), {}) || {};
  const s = all[repo];
  return s && s.room && s.keys?.owner ? { base: {}, assets: {}, ...s } : null;
}

/** Every project's cloud copy, by project folder. */
export const readSharesAll = () => readJSON(sharesFile(), {}) || {};

export function writeShare(repo, share) {
  const all = readJSON(sharesFile(), {}) || {};
  if (share) all[repo] = share;
  else delete all[repo];
  writeJSON(sharesFile(), all);
  private_(sharesFile());
}

const posix = (p) => p.split(path.sep).join('/');
const shaCache = new Map(); // abs -> { ino, mtimeMs, size, sha }
export function fileSha(abs) {
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    shaCache.delete(abs);
    return sha1(fs.readFileSync(abs));
  }
  const hit = shaCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.sha;
  const sha = sha1(fs.readFileSync(abs));
  if (shaCache.size >= 4000) shaCache.delete(shaCache.keys().next().value);
  shaCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, sha });
  return sha;
}

function walk(dir, skip, out = []) {
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {}
  for (const d of list) {
    const abs = path.join(dir, d.name);
    if (skip(d.name, abs)) continue;
    if (d.isDirectory()) walk(abs, skip, out);
    else if (d.isFile()) out.push(abs);
  }
  return out;
}

/** The files that sync both ways: all of taste/ but its cache. Repo-relative path to absolute path. */
export function syncedFiles(project) {
  const skip = (name, abs) => name === '.cache' || name === '.DS_Store' || name.includes('.tmp-') || (name.startsWith('.') && abs !== project.root);
  return new Map(walk(project.root, skip).map((abs) => [posix(path.relative(project.repo, abs)), abs]));
}

/** Whether a repo-relative path is one of the files that sync both ways. */
export const isSynced = (rel) => rel.startsWith('taste/') && !rel.startsWith('taste/.cache/') && !rel.split('/').some((s) => s.includes('.tmp-') || s === '.DS_Store');

/**
 * What to do with each file, from its fingerprint here, in the cloud and at
 * the last sync (`{rel: sha}` each). A file changed on one side only goes to
 * the other; one changed on both is a conflict.
 */
export function plan(local, cloud, base) {
  const out = { push: [], pull: [], removeHere: [], removeThere: [], conflicts: [] };
  for (const rel of new Set([...Object.keys(local), ...Object.keys(cloud)])) {
    const L = local[rel] ?? null;
    const C = cloud[rel] ?? null;
    const B = base[rel] ?? null;
    if (L === C) continue;
    if (C === B) (L ? out.push : out.removeThere).push(rel);
    else if (L === B) (C ? out.pull : out.removeHere).push(rel);
    else out.conflicts.push(rel);
  }
  return out;
}

/** True for a comment file, whose two copies are merged rather than one kept. */
export const isComment = (rel) => /^taste\/comments\/[^/]+\.json$/.test(rel);

/**
 * One comment changed in two places: the thread keeps every reply, the rest
 * comes from the copy changed last. Two different comments that took the same
 * number return null: the caller renumbers one.
 */
export function mergeComment(a, b) {
  if (!a || !b) return a || b;
  if (a.created && b.created && a.created !== b.created) return null;
  const [older, newer] = (a.updated || '') <= (b.updated || '') ? [a, b] : [b, a];
  // A reply is who wrote it and when; an edited one keeps its latest words.
  const byKey = new Map();
  for (const r of [...(older.thread || []), ...(newer.thread || [])]) {
    const k = `${r.at}\n${r.by}`;
    const had = byKey.get(k);
    if (!had || (r.edited || '') >= (had.edited || '')) byKey.set(k, r);
  }
  const thread = [...byKey.values()].sort((x, y) => String(x.at).localeCompare(String(y.at)));
  return { ...older, ...newer, thread };
}

/** Whether a repo-relative path is a screen whose losing copy goes into its history. */
export const isScreen = (rel) => rel.startsWith('taste/pages/') && ['html', 'jsx'].includes(kindOf(path.basename(rel)));

function cssRefs(css) {
  const refs = [];
  for (const m of css.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)|@import\s+["']([^"']+)["']/g)) refs.push(m[1] || m[2]);
  return refs.filter((r) => !/^(data:|https?:|\/\/|#)/.test(r)).map((r) => r.split(/[?#]/)[0]);
}

/**
 * Files the cloud copy needs to draw screens but cannot make itself: the
 * project's stylesheets and what they load, files under the public folders
 * that screens point at, and the snapshots of live screens. Repo-relative
 * path to absolute path, only inside the repo.
 */
export function assetFiles(project) {
  const out = new Map();
  const add = (abs) => {
    if (!abs || !isInside(project.repo, abs) || out.has(posix(path.relative(project.repo, abs)))) return false;
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      return false;
    }
    if (!st.isFile() || st.size > BIG) return false;
    out.set(posix(path.relative(project.repo, abs)), abs);
    return true;
  };
  const sheet = (abs, depth = 0) => {
    if (!ASSET.test(abs) || !add(abs) || !abs.endsWith('.css') || depth > 3) return;
    for (const ref of cssRefs(fs.readFileSync(abs, 'utf8'))) sheet(ref.startsWith('/') ? publicFile(ref) : path.resolve(path.dirname(abs), ref), depth + 1);
  };
  const publics = (project.config.public || []).map((d) => path.resolve(project.root, d));
  const publicFile = (ref) => publics.map((d) => [d, path.join(d, ref)]).find(([d, abs]) => isInside(d, abs) && fs.existsSync(abs))?.[1] || null;

  for (const s of project.config.styles || []) if (!/^https?:/.test(s)) sheet(path.resolve(project.root, s));
  for (const abs of walk(path.join(project.root, 'styles'), () => false)) if (abs.endsWith('.css')) for (const ref of cssRefs(fs.readFileSync(abs, 'utf8'))) sheet(ref.startsWith('/') ? publicFile(ref) : path.resolve(path.dirname(abs), ref), 1);
  for (const abs of walk(path.join(project.root, 'pages'), () => false)) {
    if (!['html', 'jsx'].includes(kindOf(path.basename(abs)))) continue;
    const src = fs.readFileSync(abs, 'utf8');
    for (const m of src.matchAll(/(?:src|href)=["'](\/[^"'?#\s]+)|url\(\s*["']?(\/[^"')?#\s]+)/g)) {
      const abs2 = publicFile(m[1] || m[2]);
      if (abs2 && ASSET.test(abs2)) sheet(abs2);
      else if (abs2) add(abs2);
    }
  }
  for (const abs of walk(path.join(project.root, '.cache', 'shots'), () => false)) if (abs.endsWith('.webp')) add(abs);
  // What syncs both ways already is there.
  for (const rel of [...out.keys()]) if (isSynced(rel)) out.delete(rel);
  return out;
}
