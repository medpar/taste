import fs from 'node:fs';
import path from 'node:path';
import { pagesDir } from './project.js';
import { TasteError, exists, mkdirp, readJSON, writeJSON } from './util.js';

/** Renaming, ordering and removing pages. A page keeps its folder name; its title lives in page.json. */

const dirOf = (project, page) => {
  if (!/^[^\\/.][^\\/]*$/.test(page || '')) throw new TasteError(`Not a page: ${page}`);
  const dir = path.join(pagesDir(project), page);
  if (!exists(dir)) throw new TasteError(`No page "${page}".`);
  return dir;
};

function patchMeta(project, page, patch) {
  const file = path.join(dirOf(project, page), 'page.json');
  const cur = readJSON(file, {}) || {};
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  const curKeys = Object.keys(cur);
  const nextKeys = Object.keys(next);
  if (curKeys.length === nextKeys.length && curKeys.every((k) => cur[k] === next[k])) return;
  writeJSON(file, next);
}

export function renamePage(project, page, title) {
  if (!title?.trim()) throw new TasteError('A page needs a name.');
  patchMeta(project, page, { title: title.trim() });
}

/** Locks a page on the canvas: nothing on it can be moved, resized, deleted or edited there. */
export function lockPage(project, page, locked) {
  patchMeta(project, page, { locked: locked ? true : undefined });
}

/** Page icons, as the page list draws them. */
export const ICONS = ['arrow', 'padlock', 'check', 'cross', 'info', 'question', 'design', 'vector', 'images', 'table', 'presentation', 'blueprint', 'swatches', 'bar-chart', 'line-chart', 'pie-chart', 'paper'];

/** Sets a page's icon in the page list; null brings back the default one. */
export function setPageIcon(project, page, icon) {
  if (icon != null && !ICONS.includes(icon)) throw new TasteError(`Unknown icon "${icon}". One of: ${ICONS.join(', ')}.`);
  patchMeta(project, page, { icon: icon || undefined });
}

/**
 * Writes the order of the pages, first to last. The list may hold the string
 * "divider" between pages: the page after it is drawn below a separator.
 */
export function orderPages(project, slugs) {
  let order = 0;
  let divider = false;
  for (const entry of slugs) {
    if (entry === 'divider' || entry?.type === 'divider') {
      divider = order > 0;
      continue;
    }
    patchMeta(project, entry, { order: ++order, divider: divider || undefined });
    divider = false;
  }
}

/** Moves a page to taste/.cache/trash. Returns the record `restorePage` takes. */
export function removePage(project, page) {
  const dir = dirOf(project, page);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(project.root, '.cache', 'trash', stamp, 'pages');
  mkdirp(dest);
  fs.renameSync(dir, path.join(dest, page));
  return { stamp, page };
}

export function restorePage(project, { stamp, page }) {
  if (!/^[\w-]+$/.test(stamp || '')) throw new TasteError('Not a trash record.');
  const from = path.join(project.root, '.cache', 'trash', stamp, 'pages', page);
  const to = path.join(pagesDir(project), page);
  if (!exists(from)) throw new TasteError('That page is no longer in the trash.');
  if (exists(to)) throw new TasteError(`A page named "${page}" exists again.`);
  fs.renameSync(from, to);
  return page;
}
