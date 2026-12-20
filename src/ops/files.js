import path from 'node:path';
import { linkComponent, listComponents, readComponent, updateProps, writeComponent } from '../core/components.js';
import { addDraft, addNote, addPage, moveItem, removeItems, renameItem, restoreItems } from '../core/items.js';
import { ICONS, orderPages, renamePage, setPageIcon } from '../core/pages.js';
import { DIR, loadProject, resolveItem } from '../core/project.js';
import { TasteError, exists, readJSON, writeJSON } from '../core/util.js';
import { openRoots } from '../server/daemon.js';
import { pagesOf } from '../server/state.js';
import { working } from './edit.js';
import { call, ifOpen, withServer } from './remote.js';

/**
 * Pages, screens, exports, projects and components: the file-level tools.
 * In Paper terms a Taste project is a file, a page is a page and a screen is
 * an artboard. Everything here is a plain change to files in taste/.
 */

const trashLog = (project) => path.join(project.root, '.cache', 'trash', 'agent.json');

// Pages

export function createPage(project, { name, icon }) {
  const page = addPage(project, name || `Page ${pagesOf(project).length + 1}`);
  if (icon) setPageIcon(project, page, icon);
  return `Created page "${page}". Add screens with taste_create_screen.`;
}

export function updatePages(project, { updates = [] }) {
  for (const u of updates) {
    if (u.name) renamePage(project, u.page, u.name);
    if (u.icon !== undefined) setPageIcon(project, u.page, u.icon);
  }
  return pagesList(project);
}

/** Orders the page list; "divider" between pages draws a separator. Every page must be listed once. */
export function arrangePages(project, { order = [] }) {
  const pages = pagesOf(project).map((p) => p.slug);
  const named = order.filter((o) => o !== 'divider' && o?.type !== 'divider');
  const missing = pages.filter((p) => !named.includes(p));
  const unknown = named.filter((p) => !pages.includes(p));
  if (missing.length || unknown.length || new Set(named).size !== named.length) {
    throw new TasteError(`List every page once. ${missing.length ? `Missing: ${missing.join(', ')}. ` : ''}${unknown.length ? `Unknown: ${unknown.join(', ')}.` : ''}`);
  }
  orderPages(project, order);
  return pagesList(project);
}

export const pagesList = (project) =>
  pagesOf(project)
    .map((p) => `${p.divider ? '──\n' : ''}${p.slug}${p.title !== p.slug ? ` "${p.title}"` : ''}${p.icon ? ` [${p.icon}]` : ''}  ${p.items.length} items`)
    .join('\n');

export { ICONS };

// Screens

/** A new draft screen: HTML, or JSX when `jsx` is given. */
export async function createScreen(project, { page, name, width, height, html, jsx }) {
  if (!page) throw new TasteError('Say which page the screen goes on.');
  const id = addDraft(project, { page, title: name || 'Untitled', width, height, html: html || '', jsx });
  await working(project, [id]);
  return `Created ${id}  (taste/pages/${id}). Write into it with taste_write or your file tools, then check it with taste_screenshot.`;
}

export function renameScreen(project, { item, name }) {
  const it = resolveItem(project, item);
  return `Renamed: ${renameItem(project, it.id, name)}`;
}

export function moveScreens(project, { items = [], page }) {
  return items
    .map((ref) => {
      const id = resolveItem(project, ref).id;
      return `${id} → ${moveItem(project, id, page)}`;
    })
    .join('\n');
}

/** Moves items to the trash in taste/.cache, where taste_restore can bring them back. */
export function trash(project, { items = [] }) {
  const ids = items.map((r) => resolveItem(project, r).id);
  const rec = removeItems(project, ids);
  const log = readJSON(trashLog(project), []) || [];
  log.push({ ...rec, ids, at: new Date().toISOString() });
  writeJSON(trashLog(project), log.slice(-50));
  return `Moved to the trash: ${ids.join(', ')}. taste_restore brings them back.`;
}

/** Brings back items: the last ones trashed, or those named. */
export function restore(project, { items = [] }) {
  const log = readJSON(trashLog(project), []) || [];
  const picks = items.length ? log.filter((e) => e.ids.some((id) => items.some((r) => id.includes(r)))) : log.slice(-1);
  if (!picks.length) throw new TasteError('Nothing in the trash matches.');
  const back = picks.flatMap((e) => restoreItems(project, e));
  writeJSON(trashLog(project), log.filter((e) => !picks.includes(e)));
  return `Restored: ${back.join(', ')}`;
}

export function note(project, { page, text, name }) {
  return `Added ${addNote(project, { page, text, name })}.`;
}

// Export

export async function exportItems(project, { items = [], format = 'png', scale, node, combined }) {
  const ids = items.map((r) => resolveItem(project, r).id);
  const { toSelector } = await import('../core/query.js');
  const body = { ids, format, scale, selector: node ? toSelector(node) : undefined };
  if (format === 'pdf' && !combined && ids.length > 1) {
    const files = await withServer(project, async (url) => {
      const out = [];
      for (const id of ids) out.push(...(await call(url, 'POST', '/api/export', { ...body, ids: [id] })).files);
      return out;
    });
    return `Saved:\n${files.join('\n')}`;
  }
  const r = await withServer(project, (url) => call(url, 'POST', '/api/export', body));
  return `Saved:\n${r.files.join('\n')}`;
}

// Projects

/** Every canvas open on this machine, and this project's pages. */
export function projects(project) {
  const roots = openRoots();
  const lines = ['Open canvases:'];
  for (const root of roots) {
    let name = path.basename(path.dirname(root));
    try {
      name = loadProject(root).name || name;
    } catch {}
    lines.push(`  ${name}  ${root}${project && root === project.root ? '  (this project)' : ''}`);
  }
  if (!roots.length) lines.push('  none');
  if (project) lines.push('', `Pages of ${project.name}:`, ...pagesList(project).split('\n').map((l) => '  ' + l));
  return lines.join('\n');
}

/** Brings a screen or page into view on the open canvas. */
export async function focus(project, { item, page, node }) {
  const id = item ? resolveItem(project, item).id : undefined;
  if (node && !id) throw new TasteError('Name the screen the element is in: item and node.');
  const r = await ifOpen(project, (url) => call(url, 'POST', '/api/focus', { id, page, node }));
  return r ? `Showing ${node ? `${node} in ` : ''}${id || page} on the canvas.` : 'The canvas is not open. Run `taste open` to see it.';
}

/** Starts a Taste project in a folder that has none: a taste/ folder with a first page. */
export async function init(_project, { folder, name }) {
  const dir = path.resolve(folder || process.cwd());
  if (exists(path.join(dir, DIR, 'taste.json'))) return `${dir}/${DIR} already exists.`;
  const { init: start } = await import('../core/init.js');
  const r = start(dir, { name });
  return typeof r === 'string' ? r : `Created ${path.join(dir, DIR)}.`;
}

// Components

export function components(project, { name } = {}) {
  if (name) {
    const c = readComponent(project, name);
    const uses = c.uses.length > 12 ? `${c.uses.slice(0, 12).map((u) => u.item).join(', ')} and ${c.uses.length - 12} more` : c.uses.map((u) => `${u.item} (${u.count})`).join(', ');
    return `${c.file}${c.link ? `   linked to ${c.link.filePath || c.link.importSource} (${c.link.exportName})` : ''}\nused in ${uses || 'no screen'}\n\n${c.code}`;
  }
  const all = listComponents(project);
  if (!all.length) return 'No components. A component is a .tsx file in taste/kit/ that JSX screens import.';
  return [`${all.length} components in taste/kit/:`, ...all.map((c) => `  ${c.name.padEnd(16)} ${String(c.uses.reduce((n, u) => n + u.count, 0)).padStart(3)} uses${c.link ? `   → ${c.link.filePath || c.link.importSource}` : ''}${c.about ? `   ${c.about}` : ''}`)].join('\n');
}

export async function writeKit(project, { name, code }) {
  const r = writeComponent(project, { name, code });
  return `${r.created ? 'Created' : 'Updated'} ${r.file}. Screens that use it render again.`;
}

export function link(project, { name, filePath, importSource, exportName }) {
  const r = linkComponent(project, name, filePath || importSource || exportName ? { filePath, importSource, exportName } : null);
  return r ? `${name} → ${r.filePath || r.importSource} (${r.exportName})` : `${name} is no longer linked.`;
}

export async function props(project, { item, updates = [] }) {
  const it = resolveItem(project, item);
  await working(project, [it.id]);
  return updates
    .map((u) => {
      const r = updateProps(project, it.id, u);
      return `<${u.component}> on line${r.lines.length === 1 ? '' : 's'} ${r.lines.join(', ')}: ${[...Object.keys(u.props || {}), ...(u.resetProps || []).map((k) => `${k} (reset)`)].join(', ')}`;
    })
    .join('\n');
}
