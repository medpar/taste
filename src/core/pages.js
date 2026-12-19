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
  writeJSON(file, { ...(readJSON(file, {}) || {}), ...patch });
}

export function renamePage(project, page, title) {
  if (!title?.trim()) throw new TasteError('A page needs a name.');
  patchMeta(project, page, { title: title.trim() });
}

/** Writes the order of the pages, first to last. */
export function orderPages(project, slugs) {
  slugs.forEach((page, i) => patchMeta(project, page, { order: i + 1 }));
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
