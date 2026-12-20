import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TasteError, exists, mtime, parseMeta, readHead, readJSON, real, titleFromFile } from './util.js';

export const DIR = 'taste';
export const CONFIG = 'taste.json';
export const HOME = process.env.TASTE_HOME || path.join(os.homedir(), '.taste');

const DEFAULTS = {
  name: '',
  viewport: { width: 1440, height: 900 },
  sources: {},
  styles: [],
  head: '',
  public: [],
  jsx: { alias: { '@kit/': 'kit/' } },
};

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif']);

/** Walks up from `start` to the nearest `taste/` folder. Returns its path or null. */
export function findRoot(start = process.cwd()) {
  let d = path.resolve(start);
  for (;;) {
    if (path.basename(d) === DIR && exists(path.join(d, CONFIG))) return d;
    if (exists(path.join(d, DIR, CONFIG))) return path.join(d, DIR);
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

/**
 * @typedef {{root: string, repo: string, name: string, config: typeof DEFAULTS}} Project
 * `root` is the taste/ folder, `repo` the project that contains it.
 */

/** @returns {Project} */
export function loadProject(start) {
  const found = findRoot(start || process.env.TASTE_PROJECT || process.cwd());
  // One project has one path, however it was reached (the Mac app says /tmp where node says /private/tmp).
  const root = found && real(found);
  if (!root) throw new TasteError('No taste/ folder found here. Run `taste init` in your project first.');
  const raw = readJSON(path.join(root, CONFIG)) || {};
  const config = { ...DEFAULTS, ...raw, viewport: { ...DEFAULTS.viewport, ...raw.viewport }, jsx: { ...DEFAULTS.jsx, ...raw.jsx } };
  const repo = path.dirname(root);
  return { root, repo, name: config.name || path.basename(repo), config };
}

export function kindOf(file) {
  const f = file.toLowerCase();
  if (f.endsWith('.live.json')) return 'live';
  if (f.endsWith('.note.md')) return 'note';
  const ext = path.extname(f);
  if (ext === '.html') return 'html';
  if (ext === '.jsx' || ext === '.tsx') return 'jsx';
  if (IMAGE.has(ext)) return 'image';
  return null;
}

export const isFrame = (kind) => kind === 'html' || kind === 'jsx' || kind === 'live';

export const pagesDir = (project) => path.join(project.root, 'pages');

/** Splits "workspace/01-home.html" into its page and file, refusing anything that escapes pages/. */
export function splitId(id) {
  const i = id.indexOf('/');
  const page = id.slice(0, i);
  const file = id.slice(i + 1);
  if (i < 1 || !file || /[\\/]|^\.\.?$/.test(file) || /[\\/]|^\.\.?$/.test(page)) throw new TasteError(`Not an item id: ${id}`);
  return { page, file };
}

export function itemPath(project, id) {
  const { page, file } = splitId(id);
  return path.join(pagesDir(project), page, file);
}

const NAT = new Intl.Collator(undefined, { numeric: true });
const itemCache = new Map(); // abs -> {ino, mtimeMs, size, repo, item}
const textCache = new Map(); // abs -> {ino, mtimeMs, size, value}
const jsonCache = new Map(); // abs -> {ino, mtimeMs, size, value}

function lruSet(map, key, val, cap) {
  map.delete(key);
  map.set(key, val);
  if (map.size > cap) map.delete(map.keys().next().value);
}

function statOf(abs) {
  try {
    return fs.statSync(abs);
  } catch {
    return null;
  }
}

const fresh = (hit, st) => !!hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size;

function readJsonCached(abs, fallback = {}) {
  const st = statOf(abs);
  if (!st?.isFile()) return fallback;
  const hit = jsonCache.get(abs);
  if (fresh(hit, st)) return hit.value;
  const value = readJSON(abs, fallback);
  lruSet(jsonCache, abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value }, 2000);
  return value;
}

function readBriefCached(abs) {
  const st = statOf(abs);
  if (!st?.isFile()) return null;
  const hit = textCache.get(abs);
  if (fresh(hit, st)) return hit.value;
  let value = null;
  try {
    value = fs.readFileSync(abs, 'utf8').trim() || null;
  } catch {}
  lruSet(textCache, abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value }, 1000);
  return value;
}

function readItem(project, page, file) {
  const kind = kindOf(file);
  if (!kind) return null;
  const abs = path.join(pagesDir(project), page, file);
  const st = statOf(abs);
  if (!st?.isFile()) return null;
  const hit = itemCache.get(abs);
  if (fresh(hit, st) && hit.repo === project.repo) {
    return { ...hit.item };
  }
  const item = { id: `${page}/${file}`, page, file, kind, title: titleFromFile(file), path: path.relative(project.repo, abs), mtime: Math.floor(st.mtimeMs) };
  if (kind === 'live') {
    const live = readJSON(abs, {});
    Object.assign(item, { source: live.source, route: live.path || '/', url: live.url, fullPage: !!live.fullPage, wait: live.wait });
    if (live.title) item.title = live.title;
    if (live.width) item.width = +live.width;
    if (live.height) item.height = +live.height;
  } else if (kind === 'html' || kind === 'jsx') {
    const meta = parseMeta(readHead(abs));
    if (meta.title) item.title = meta.title;
    if (meta.width) item.width = +meta.width;
    if (meta.height) item.height = +meta.height;
    if (meta.from) item.from = meta.from;
    if (meta['variant-of']) {
      item.variantOf = `${page}/${meta['variant-of']}`;
      item.label = meta.label || null;
      if (!meta.title && meta.label) item.title = meta.label;
    }
  }
  lruSet(itemCache, abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, repo: project.repo, item }, 4000);
  return { ...item };
}

/** Lists pages and their items. Layout is merged in by `layout.js`. */
export function scan(project) {
  const dir = pagesDir(project);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const pages = [];
  for (const d of entries) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const pdir = path.join(dir, d.name);
    const meta = readJsonCached(path.join(pdir, 'page.json'), {});
    const items = [];
    for (const f of fs.readdirSync(pdir, { withFileTypes: true })) {
      if (!f.isFile() || f.name.startsWith('.') || f.name.includes('.tmp-')) continue;
      const it = readItem(project, d.name, f.name);
      if (it) items.push(it);
    }
    items.sort((a, b) => NAT.compare(a.file, b.file));
    const brief = readBriefCached(path.join(pdir, 'brief.md'));
    pages.push({ slug: d.name, title: meta.title || titleFromFile(d.name), order: meta.order ?? 1000, icon: meta.icon || null, divider: !!meta.divider, locked: !!meta.locked, brief, items });
  }
  return pages.sort((a, b) => a.order - b.order || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

export function findItem(project, id) {
  const { page, file } = splitId(id);
  return readItem(project, page, file);
}

/** Accepts an id, a file path, or a unique fragment of either. */
export function resolveItem(project, ref) {
  const norm = ref.replace(/^taste\/pages\//, '').replace(/^pages\//, '');
  // O(1) fast path when ref is already an exact `page/file` id.
  if (norm.includes('/') && !norm.includes('\\')) {
    try {
      const hit = findItem(project, norm);
      if (hit) return hit;
    } catch {}
  }
  const all = scan(project).flatMap((p) => p.items);
  const exact = all.find((i) => i.id === norm || i.path === ref);
  if (exact) return exact;
  let hits = all.filter((i) => i.id.includes(norm));
  // "workspace/03" means the page workspace, not live-workspace: a match from the start of the id wins.
  if (hits.length > 1 && hits.some((i) => i.id.startsWith(norm))) hits = hits.filter((i) => i.id.startsWith(norm));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new TasteError(`No item matches "${ref}". Run \`taste status\` to list them.`);
  throw new TasteError(`"${ref}" matches ${hits.length} items: ${hits.slice(0, 6).map((i) => i.id).join(', ')}`);
}

/** Where a live item points: `{origin, path}`. */
export function liveTarget(project, item) {
  if (item.url) {
    const u = new URL(item.url);
    return { origin: u.origin, path: u.pathname + u.search + u.hash };
  }
  const src = project.config.sources?.[item.source] || Object.values(project.config.sources || {})[0];
  if (!src?.url) throw new TasteError(`${item.id} names source "${item.source}" but taste.json has no such source.`);
  return { origin: new URL(src.url).origin, path: item.route || '/' };
}
