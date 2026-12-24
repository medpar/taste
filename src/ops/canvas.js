import fs from 'node:fs';
import path from 'node:path';
import { listComments } from '../core/comments.js';
import { NOTES_HEADING, projectGuide } from '../core/guide.js';
import { discoverRoutes } from '../core/init.js';
import { formatStyles, formatTree } from '../core/inspect.js';
import { toSelector } from '../core/query.js';
import { addLive, addNote, addPage } from '../core/items.js';
import { tidy as tidyPage } from '../core/layout.js';
import { isFrame, itemPath, resolveItem, scan } from '../core/project.js';
import { TasteError, writeFile } from '../core/util.js';
import { writeBrief } from '../core/briefs.js';
import { running } from '../server/daemon.js';
import { pagesOf } from '../server/state.js';
import { call, withServer } from './remote.js';

/** Operations on the canvas itself: screenshots, live screens, references. */

const rel = (p) => path.relative(process.cwd(), p) || p;

/** Screenshots one item, one element of it (`selector`), or every screen of a page. Returns `{text, files}`. */
export async function shot(project, { ref, scale, out, selector }) {
  const page = ref && !ref.includes('/') ? scan(project).find((p) => p.slug === ref) : null;
  const items = page ? page.items.filter((i) => isFrame(i.kind)) : [resolveItem(project, ref)];
  if (!items.length) throw new TasteError(`Page "${ref}" has no screens.`);
  const files = await withServer(project, async (url) => {
    const res = [];
    for (const it of items) res.push(await call(url, 'POST', '/api/shot', { id: it.id, scale: scale ? +scale : 1, selector: page || !selector ? undefined : toSelector(selector) }));
    return res;
  });
  if (out && files.length === 1) {
    fs.copyFileSync(files[0].path, path.resolve(out));
    files[0].path = path.resolve(out);
  }
  return { text: files.map((f) => `${rel(f.path)}${f.width ? `  ${f.width}x${f.height}` : ''}`).join('\n'), files: files.map((f) => f.path) };
}

/**
 * A rendered screen read as text: its layer tree, or with `selector` and
 * `styles` the computed styles of one element and the tokens they match.
 */
export async function inspect(project, { ref, selector, styles, depth }) {
  const item = resolveItem(project, ref);
  if (!isFrame(item.kind)) throw new TasteError(`${item.id} is not a screen.`);
  const wantStyles = !!(styles || selector) && styles !== false && !depth;
  const r = await withServer(project, (url) => call(url, 'POST', '/api/inspect', { id: item.id, selector: selector && toSelector(selector), styles: wantStyles, depth: depth ? +depth : undefined }));
  return wantStyles ? formatStyles(item, selector, r.result) : formatTree(item, r.result);
}

/** Saves screens to ~/Downloads/Taste as PNG files or one PDF. */
export async function exportScreens(project, { ref, format = 'png', scale }) {
  const page = ref && !ref.includes('/') ? scan(project).find((p) => p.slug === ref) : null;
  const ids = page ? page.items.filter((i) => isFrame(i.kind)).map((i) => i.id) : [resolveItem(project, ref).id];
  const r = await withServer(project, (url) => call(url, 'POST', '/api/export', { ids, format, scale: scale ? +scale : 2, name: page?.title }));
  return r.files.join('\n');
}

export async function sync(project, { page } = {}) {
  const { results } = await withServer(project, (url) => call(url, 'POST', '/api/sync', page ? { page } : {}));
  if (!results.length) return 'No live screens to sync. Add one with `taste add live <page> <route>`.';
  const by = (s) => results.filter((r) => r.status === s);
  const lines = [`${results.length} live screens: ${by('changed').length} changed, ${by('new').length} new, ${by('same').length} unchanged${by('sign-in').length ? `, ${by('sign-in').length} need a sign-in` : ''}${by('error').length ? `, ${by('error').length} failed` : ''}`];
  for (const r of results) if (r.status !== 'same') lines.push(`  ${r.status.padEnd(8)} ${r.id}${r.error ? `  ${r.error}` : ''}`);
  return lines.join('\n');
}

export async function fork(project, { ref, as }) {
  const item = resolveItem(project, ref);
  const r = await withServer(project, (url) => call(url, 'POST', '/api/fork', { id: item.id, as }));
  return `Draft created: ${r.path}\nIt uses the app's own classes; its CSS is ${r.styles} (generated, do not open it).`;
}

export function add(project, { what, page, value, source, width, height, name, fullPage }) {
  if (what === 'page') return `Page ${addPage(project, page)} created.`;
  if (!page || !value) throw new TasteError('Usage: taste add live <page> <route or url>   |   taste add note <page> "text"');
  if (what === 'note') return `${addNote(project, { page, text: value, name })} created.`;
  if (what === 'live') {
    const isUrl = /^https?:\/\//.test(value);
    const sources = Object.keys(project.config.sources || {});
    if (!isUrl && !sources.length) throw new TasteError('taste.json has no sources. Add one, or give a full URL.');
    return `${addLive(project, { page, name, width, height, fullPage, ...(isUrl ? { url: value } : { source: source || sources[0], route: value }) })} created.`;
  }
  throw new TasteError('Usage: taste add page <title> | live <page> <route or url> | note <page> "text"');
}

/** Creates a live screen for every static route of a Next.js app. */
export function discover(project, { source, page = 'screens' } = {}) {
  const sources = Object.keys(project.config.sources || {});
  if (!sources.length) throw new TasteError('taste.json has no sources. Add the app\'s URL under "sources" first.');
  const have = new Set(pagesOf(project).flatMap((p) => p.items).filter((i) => i.kind === 'live').map((i) => i.route));
  const routes = discoverRoutes(project.repo).filter((r) => !have.has(r));
  for (const route of routes) addLive(project, { page, source: source || sources[0], route });
  return routes.length ? `Added ${routes.length} live screens to page "${page}":\n${routes.map((r) => '  ' + r).join('\n')}` : 'Every static route already has a live screen.';
}

/** Reference images and notes, with the paths an agent needs to open them. */
export function refs(project, { page } = {}) {
  const commentsByItem = new Map();
  for (const c of listComments(project)) {
    if (c.status === 'closed') continue;
    let arr = commentsByItem.get(c.item);
    if (!arr) commentsByItem.set(c.item, (arr = []));
    arr.push(c);
  }
  const lines = [];
  for (const p of scan(project)) {
    if (page && p.slug !== page) continue;
    const items = p.items.filter((i) => i.kind === 'image' || i.kind === 'note');
    if (!items.length && !p.brief) continue;
    lines.push(`${p.slug}`);
    if (p.brief) lines.push(`  brief  taste/pages/${p.slug}/brief.md`, ...p.brief.split('\n').map((l) => '         ' + l));
    for (const it of items) {
      if (it.kind === 'image') lines.push(`  image  ${it.path}`);
      else lines.push(`  note   ${it.path}`, ...fs.readFileSync(itemPath(project, it.id), 'utf8').trim().split('\n').map((l) => '         ' + l));
      for (const c of commentsByItem.get(it.id) || []) lines.push(`         ${c.id}: ${c.body.split('\n')[0]}`);
    }
  }
  return lines.length ? lines.join('\n') : 'No reference images or notes yet. The person adds them by pasting onto the canvas.';
}

export async function selection(project) {
  const url = await running(project.root);
  if (!url) return 'The canvas is not open, so nothing is selected.';
  const sel = await call(url, 'GET', '/api/selection');
  if (!sel.items?.length && !sel.element) return 'Nothing is selected on the canvas.';
  const lines = (sel.items || []).map((id) => `item     taste/pages/${id}`);
  if (sel.element) lines.push(`element  ${sel.element.describe || sel.element.selector}${sel.element.line ? `  (line ${sel.element.line})` : ''}`);
  if (sel.comment) lines.push(`comment  ${sel.comment}`);
  return lines.join('\n');
}

export function guide(project, { write } = {}) {
  let text = projectGuide(project);
  if (!write) return text;
  // Whatever the project wrote under "Project notes" survives a regenerated guide.
  const file = path.join(project.root, 'AGENTS.md');
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const at = old.indexOf(NOTES_HEADING);
  if (at >= 0) text = text.slice(0, text.indexOf(NOTES_HEADING)) + old.slice(at);
  writeFile(file, text);
  return 'Wrote taste/AGENTS.md.';
}

const said = (p, n) => `${p.title}: ${p.locked ? 'locked, left as it is' : n ? `${n} ${n === 1 ? 'screen' : 'screens'} moved` : 'in order already'}`;

/** Puts screens in even rows with no gaps, on one page or all of them. `rows` names the screens of each row; `files` goes by file name. */
export function tidy(project, { page, rows, files } = {}) {
  if (rows?.length && !page) throw new TasteError('Say which page the rows are for.');
  const pages = pagesOf(project).filter((p) => !page || p.slug === page);
  if (!pages.length) throw new TasteError(`No page "${page}". Run \`taste status\` to list them.`);
  const names = rows?.map((row) => row.map((ref) => {
    const it = pages[0].items.find((i) => i.id === ref || i.file === ref) || resolveItem(project, ref);
    if (!pages[0].items.some((i) => i.id === it.id)) throw new TasteError(`${it.id} is not on the page "${page}". Move it there first with taste_move_screens.`);
    return it.file;
  }));
  return pages.map((p) => said(p, tidyPage(project, p, { rows: names, files }))).join('\n');
}

/** A page's brief: prints it, or with `text` writes it (an empty text removes it). */
export function brief(project, { page, text } = {}) {
  const pages = scan(project);
  if (text != null) {
    const p = pages.find((x) => x.slug === page);
    if (!p) throw new TasteError(`No page "${page}". Run \`taste status\` to list them.`);
    writeBrief(project, p.slug, text);
    return text.trim() ? `Wrote taste/pages/${p.slug}/brief.md.` : `Removed the brief of ${p.slug}.`;
  }
  const list = page ? pages.filter((p) => p.slug === page) : pages;
  if (page && !list.length) throw new TasteError(`No page "${page}". Run \`taste status\` to list them.`);
  const out = list.filter((p) => p.brief).map((p) => `${p.slug} (taste/pages/${p.slug}/brief.md)\n${p.brief}`);
  return out.length ? out.join('\n\n') : `${page ? `The ${page} page has no brief` : 'No page has a brief'} yet. Write one with \`taste brief <page> --set "..."\`, or edit taste/pages/<page>/brief.md.`;
}
