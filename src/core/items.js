import fs from 'node:fs';
import path from 'node:path';
import { listComments } from './comments.js';
import { patchLayout, readLayout, writeLayout } from './layout.js';
import { itemPath, kindOf, pagesDir, splitId } from './project.js';
import { TasteError, exists, mkdirp, slug, writeFile, writeJSON } from './util.js';

/** Creating, renaming and removing the files that make up a page. */

const EXT = { live: '.live.json', note: '.note.md' };

function freeName(dir, base, ext) {
  let file = `${base}${ext}`;
  if (!exists(path.join(dir, file))) return file;
  const taken = new Set(fs.readdirSync(dir));
  for (let n = 2; taken.has(file); n++) file = `${base}-${n}${ext}`;
  return file;
}

export function addPage(project, title) {
  const name = slug(title);
  const dir = path.join(pagesDir(project), name);
  if (exists(dir)) throw new TasteError(`A page named "${name}" already exists.`);
  mkdirp(dir);
  if (title && title !== name) writeJSON(path.join(dir, 'page.json'), { title });
  return name;
}

const pageDir = (project, page) => {
  const dir = path.join(pagesDir(project), slug(page));
  mkdirp(dir);
  return dir;
};

const place = (project, page, file, box) => box && Number.isFinite(box.x) && patchLayout(project, slug(page), { [file]: box });

/** A live screen: a pointer to a URL of the running app. */
export function addLive(project, { page, name, source, route, url, width, height, fullPage, box }) {
  const dir = pageDir(project, page);
  const label = name || (url || route || 'screen').replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '') || 'home';
  const file = freeName(dir, slug(label) || 'home', EXT.live);
  const body = { ...(source ? { source } : {}), ...(url ? { url } : { path: route || '/' }), ...(width ? { width: +width } : {}), ...(height ? { height: +height } : {}), ...(fullPage ? { fullPage: true } : {}) };
  writeJSON(path.join(dir, file), body);
  place(project, page, file, box);
  return `${slug(page)}/${file}`;
}

export function addNote(project, { page, text = '', name, box, color }) {
  const dir = pageDir(project, page);
  const file = freeName(dir, slug(name || text.split('\n')[0].slice(0, 32) || 'note'), EXT.note);
  writeFile(path.join(dir, file), text);
  if (box) patchLayout(project, slug(page), { [file]: { ...box, ...(color ? { color } : {}) } });
  return `${slug(page)}/${file}`;
}

export function writeNote(project, id, text) {
  if (kindOf(splitId(id).file) !== 'note') throw new TasteError(`${id} is not a note.`);
  writeFile(itemPath(project, id), text);
}

const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/avif': '.avif' };

/** Saves a pasted or dropped reference image into a page. */
export function addImage(project, { page, name, type, data, box }) {
  const dir = pageDir(project, page);
  const ext = IMAGE_EXT[type] || (name && path.extname(name).toLowerCase()) || '.png';
  if (kindOf('x' + ext) !== 'image') throw new TasteError('Only images can be dropped on the canvas.');
  const base = slug((name || '').replace(/\.[a-z0-9]+$/i, '')) || `ref-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
  const file = freeName(dir, base === 'image' ? `ref-${Date.now().toString(36)}` : base, ext);
  writeFile(path.join(dir, file), data);
  place(project, page, file, box);
  return `${slug(page)}/${file}`;
}

/** Moves every comment and the layout entry of an item to its new id. */
function retarget(project, from, to) {
  for (const c of listComments(project, { item: from })) {
    c.item = to;
    writeJSON(path.join(project.root, 'comments', `${c.id}.json`), c);
  }
}

/** A screen that names itself in its first-line comment keeps that name in step with a rename. */
function retitle(file, title) {
  if (!/\.(html?|jsx|tsx)$/.test(file) || !exists(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const nl = text.indexOf('\n');
  const head = nl < 0 ? text : text.slice(0, nl);
  if (!/(?:<!--|\/\/|\/\*)\s*taste\b/.test(head)) return;
  const safe = title.replace(/"/g, "'");
  const next = head.replace(/\btitle=(?:"[^"]*"|'[^']*'|[^\s>*]+)/, () => `title="${safe}"`);
  if (next !== head) fs.writeFileSync(file, next + (nl < 0 ? '' : text.slice(nl)));
}

export function renameItem(project, id, title) {
  const { page, file } = splitId(id);
  const kind = kindOf(file);
  const ext = EXT[kind] || path.extname(file);
  const prefix = /^(\d+[-_.])/.exec(file)?.[1] || '';
  const dir = path.join(pagesDir(project), page);
  const next = `${prefix}${slug(title)}${ext}`;
  if (next !== file && exists(path.join(dir, next))) throw new TasteError(`${page}/${next} already exists.`);
  retitle(path.join(dir, file), title);
  if (next === file) return id;
  fs.renameSync(path.join(dir, file), path.join(dir, next));
  const layout = readLayout(project, page);
  if (layout[file]) {
    layout[next] = layout[file];
    delete layout[file];
    writeLayout(project, page, layout);
  }
  retarget(project, id, `${page}/${next}`);
  return `${page}/${next}`;
}

/** The numeric prefix the next screen of a page takes: "04-" after "03-…". */
function nextPrefix(dir) {
  let max = 0;
  for (const f of fs.readdirSync(dir)) {
    const n = /^(\d+)[-_.]/.exec(f);
    if (n) max = Math.max(max, +n[1]);
  }
  return `${String(max + 1).padStart(2, '0')}-`;
}

/** A new, empty draft screen. The canvas makes one with the frame tool; agents fill it in. */
export function addDraft(project, { page, title = 'Untitled', width, height, box, html = '', jsx }) {
  const dir = pageDir(project, page);
  const file = freeName(dir, nextPrefix(dir) + (slug(title) || 'untitled'), jsx != null ? '.tsx' : '.html');
  const w = Math.round(width || box?.w || project.config.viewport.width);
  const attrs = `taste width=${w}${height ? ` height=${Math.round(height)}` : ''} title="${title.replace(/"/g, "'")}"`;
  // A JSX draft keeps its imports first; the meta comment goes on the line after them.
  const body = jsx != null ? String(jsx).trim() || '<main layer-name="Screen"></main>' : html || '<main data-layer="Screen"></main>';
  const text = jsx != null ? withMeta(body, `// ${attrs}`) : `<!-- ${attrs} -->\n${body}`;
  writeFile(path.join(dir, file), `${text}\n`);
  if (box) patchLayout(project, slug(page), { [file]: { ...box, w, mw: w } });
  return `${slug(page)}/${file}`;
}

function withMeta(code, meta) {
  const lines = code.split('\n');
  let n = 0;
  while (n < lines.length && /^\s*(import\b|$)/.test(lines[n])) n++;
  return [...lines.slice(0, n), meta, ...lines.slice(n)].join('\n');
}

/** Moves an item to another page, keeping its file name when it is free there. */
export function moveItem(project, id, to) {
  const next = copyItem(project, id, { page: to });
  fs.rmSync(itemPath(project, id));
  const { page, file } = splitId(id);
  const layout = readLayout(project, page);
  if (layout[file]) {
    delete layout[file];
    writeLayout(project, page, layout);
  }
  return next;
}

/** Copies an item into a page (the same one or another), next to the original or at `box`. */
export function copyItem(project, id, { page: to, box } = {}) {
  const { page, file } = splitId(id);
  const kind = kindOf(file);
  const ext = EXT[kind] || path.extname(file);
  const target = to ? slug(to) : page;
  const dir = pageDir(project, target);
  const base = file.slice(0, -ext.length);
  const next = target === page ? freeName(dir, `${base}-copy`, ext) : freeName(dir, base, ext);
  fs.copyFileSync(itemPath(project, id), path.join(dir, next));
  const from = readLayout(project, page)[file];
  const spot = box || (from && (target === page ? { ...from, x: from.x + (from.w || 0) + 80 } : from));
  if (spot) patchLayout(project, target, { [next]: spot });
  return `${target}/${next}`;
}

export const duplicateItem = (project, id) => copyItem(project, id);

const trashDir = (project, stamp) => path.join(project.root, '.cache', 'trash', stamp);

/**
 * Removes items from the canvas. The files go to taste/.cache/trash, not away,
 * and the record returned brings them back with `restoreItems`.
 */
export function removeItems(project, ids) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const items = [];
  const layoutByPage = new Map();
  const patchByPage = new Map();
  for (const id of ids) {
    const { page, file } = splitId(id);
    const src = itemPath(project, id);
    if (!exists(src)) continue;
    let layout = layoutByPage.get(page);
    if (!layout) layoutByPage.set(page, (layout = readLayout(project, page)));
    const box = layout[file] || null;
    const dest = path.join(trashDir(project, stamp), page);
    mkdirp(dest);
    fs.renameSync(src, path.join(dest, file));
    let p = patchByPage.get(page);
    if (!p) patchByPage.set(page, (p = {}));
    p[file] = null;
    items.push({ id, page, file, box });
  }
  for (const [page, patch] of patchByPage) patchLayout(project, page, patch);
  return { stamp, items };
}

/** Undoes `removeItems`: the files come back where they were, with their boxes. */
export function restoreItems(project, { stamp, items = [] }) {
  if (!/^[\w-]+$/.test(stamp || '')) throw new TasteError('Not a trash record.');
  const back = [];
  const patchByPage = new Map();
  for (const { id, box } of items) {
    const { page, file } = splitId(id);
    const from = path.join(trashDir(project, stamp), page, file);
    const to = itemPath(project, id);
    if (!exists(from) || exists(to)) continue;
    mkdirp(path.dirname(to));
    fs.renameSync(from, to);
    if (box) {
      let p = patchByPage.get(page);
      if (!p) patchByPage.set(page, (p = {}));
      p[file] = box;
    }
    back.push(id);
  }
  for (const [page, patch] of patchByPage) patchLayout(project, page, patch);
  return back;
}
