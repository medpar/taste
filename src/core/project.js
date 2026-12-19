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

function readItem(project, page, file) {
  const kind = kindOf(file);
  if (!kind) return null;
  const abs = path.join(pagesDir(project), page, file);
  const item = { id: `${page}/${file}`, page, file, kind, title: titleFromFile(file), path: path.relative(project.repo, abs), mtime: mtime(abs) };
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
  return item;
}

/** Lists pages and their items. Layout is merged in by `layout.js`. */
export function scan(project) {
  const dir = pagesDir(project);
  if (!exists(dir)) return [];
  const pages = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const meta = readJSON(path.join(dir, d.name, 'page.json'), {});
    const items = fs
      .readdirSync(path.join(dir, d.name), { withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.startsWith('.') && !f.name.includes('.tmp-'))
      .map((f) => readItem(project, d.name, f.name))
      .filter(Boolean)
      .sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
    let brief = null;
    try {
      brief = fs.readFileSync(path.join(dir, d.name, 'brief.md'), 'utf8').trim() || null;
    } catch {}
    pages.push({ slug: d.name, title: meta.title || titleFromFile(d.name), order: meta.order ?? 1000, icon: meta.icon || null, divider: !!meta.divider, brief, items });
  }
  return pages.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}

export function findItem(project, id) {
  const { page, file } = splitId(id);
  if (!exists(path.join(pagesDir(project), page, file))) return null;
  return readItem(project, page, file);
}

/** Accepts an id, a file path, or a unique fragment of either. */
export function resolveItem(project, ref) {
  const all = scan(project).flatMap((p) => p.items);
  const norm = ref.replace(/^taste\/pages\//, '').replace(/^pages\//, '');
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
