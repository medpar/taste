import fs from 'node:fs';
import path from 'node:path';
import { TasteError, writeFile } from '../util.js';
import { listSets, readSet, writeSet } from './store.js';

/** Files in taste/ that can use a token: screens, stylesheets and components. */
const USES = ['pages', 'styles', 'kit'];
const TEXT = /\.(html?|tsx|jsx|ts|js|css|md|json)$/;

function* files(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (TEXT.test(e.name)) yield p;
  }
}

const pattern = (name) => new RegExp(`${name.replace(/[-]/g, '\\-')}(?![\\w-])`, 'g');

/** Where a token is used in taste/: `[{file, count}]`, paths relative to taste/. */
export function tokenUses(project, name) {
  const re = pattern(name);
  const out = [];
  for (const dir of USES)
    for (const f of files(path.join(project.root, dir))) {
      const n = (fs.readFileSync(f, 'utf8').match(re) || []).length;
      if (n) out.push({ file: path.relative(project.root, f), count: n });
    }
  return out;
}

/**
 * Renames a token in its set and in every screen, stylesheet and component of taste/ that uses it.
 * Code outside taste/ is left alone; the result says how many files changed.
 */
export function renameToken(project, name, to, set) {
  if (!/^--[\w-]+$/.test(to || '')) throw new TasteError(`"${to}" is not a token name. Names look like --color-text.`);
  if (to === name) return { name, files: [] };
  const sets = set ? [set] : listSets(project);
  const target = sets.find((s) => readSet(project, s).some((t) => t.name === name));
  if (!target) throw new TasteError(`No token named ${name}.`);
  if (listSets(project).some((s) => readSet(project, s).some((t) => t.name === to))) throw new TasteError(`${to} already exists.`);
  writeSet(project, target, readSet(project, target).map((t) => (t.name === name ? { ...t, name: to } : t)));
  const re = pattern(name);
  const changed = [];
  for (const { file } of tokenUses(project, name)) {
    const abs = path.join(project.root, file);
    writeFile(abs, fs.readFileSync(abs, 'utf8').replace(re, to));
    changed.push(file);
  }
  return { name: to, set: target, files: changed };
}
