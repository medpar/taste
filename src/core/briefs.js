import fs from 'node:fs';
import path from 'node:path';
import { pagesDir } from './project.js';
import { TasteError, exists, writeFile } from './util.js';

/**
 * A page's brief: taste/pages/<page>/brief.md, a few lines on what the page is
 * for, who uses it and the direction. The person writes it on the canvas or an
 * agent writes it from the references; agents read it before designing there.
 */

const fileOf = (project, page) => path.join(pagesDir(project), page, 'brief.md');

export function readBrief(project, page) {
  try {
    return fs.readFileSync(fileOf(project, page), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

/** Writes a brief; an empty text removes it. */
export function writeBrief(project, page, text = '') {
  if (!/^[\w.-]+$/.test(page || '') || !exists(path.join(pagesDir(project), page))) throw new TasteError(`No page "${page}". Run \`taste status\` to list them.`);
  const file = fileOf(project, page);
  if (!text.trim()) return void fs.rmSync(file, { force: true });
  writeFile(file, text.trim() + '\n');
}
