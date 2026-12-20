import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { init } from './init.js';
import { CONFIG, DIR, HOME, isFrame, kindOf, loadProject, scan } from './project.js';
import { TasteError, exists, mtime, readJSON, real, writeJSON } from './util.js';

/**
 * The designs this machine knows: every project whose canvas was opened here,
 * kept in ~/.taste/projects.json as { "<project folder>": { opened, archived } }.
 * The dashboard lists them; nothing here is part of a project's files.
 */

const file = () => path.join(HOME, 'projects.json');
/** The list, with two paths to one folder (/tmp and /private/tmp) merged into one design. */
function read() {
  const out = {};
  for (const [repo, entry] of Object.entries(readJSON(file(), {}) || {})) {
    const key = real(repo);
    if (!out[key] || String(entry?.opened || '') > String(out[key].opened || '')) out[key] = entry;
  }
  return out;
}
const now = () => new Date().toISOString();

/** The project folder (the one that holds taste/) for a path to it or to its taste/ folder. */
export function repoOf(dir) {
  const abs = real(path.resolve(dir));
  return path.basename(abs) === DIR && exists(path.join(abs, CONFIG)) ? path.dirname(abs) : abs;
}

const hasTaste = (repo) => exists(path.join(repo, DIR, CONFIG));

/**
 * Lists projects opened before Taste kept this list, such as the Mac app's
 * recent projects, below the ones it knows. Known and archived designs stay as they are.
 */
export function seed(dirs) {
  const all = read();
  const fresh = dirs.map(repoOf).filter((repo) => !all[repo] && hasTaste(repo));
  for (const repo of fresh) all[repo] = { opened: null };
  if (fresh.length) writeJSON(file(), all);
  return fresh.length;
}

/** Notes that a project was opened. Opening an archived design brings it back. */
export function remember(dir) {
  const repo = repoOf(dir);
  const all = read();
  all[repo] = { opened: now() };
  writeJSON(file(), all);
  return repo;
}

/** A design as the dashboard shows it: name, size, when it changed, and the screen to use as its cover. */
function describe(repo, entry) {
  const base = { repo, name: path.basename(repo), opened: entry.opened || null, archived: entry.archived || null };
  if (!hasTaste(repo)) return { ...base, missing: true };
  try {
    const project = loadProject(path.join(repo, DIR));
    const pages = scan(project);
    const items = pages.flatMap((p) => p.items);
    const shot = (id) => path.join(project.root, '.cache', 'shots', `${id}.webp`);
    // The first screen's thumbnail, or else the first image: a moodboard has no screens yet.
    const frame = items.find((it) => isFrame(it.kind) && exists(shot(it.id)));
    const image = !frame && items.find((it) => it.kind === 'image');
    let open = 0;
    try {
      for (const f of fs.readdirSync(path.join(project.root, 'comments'))) if (f.endsWith('.json') && readJSON(path.join(project.root, 'comments', f))?.status === 'open') open++;
    } catch {}
    const edited = Math.max(mtime(path.join(project.root, CONFIG)) || 0, ...items.map((it) => it.mtime || 0));
    return {
      ...base,
      name: project.name,
      pages: pages.length,
      screens: items.filter((it) => isFrame(it.kind)).length,
      comments: open,
      edited: edited ? new Date(edited).toISOString() : null,
      cover: frame ? { id: frame.id, v: mtime(shot(frame.id)) } : image ? { id: image.id, v: image.mtime } : null,
    };
  } catch (e) {
    return { ...base, error: e.message };
  }
}

/** Every known design, the most recently opened first. */
export function designs() {
  return Object.entries(read())
    .map(([repo, entry]) => describe(repo, entry))
    .sort((a, b) => String(b.opened || b.edited || '').localeCompare(String(a.opened || a.edited || '')));
}

/** The cover image of a design, or null: a thumbnail the canvas already made, or an image on a page. */
export function coverFile(repo, id) {
  if (!read()[repo] || !/^[^/\\]+\/[^/\\]+$/.test(id) || id.split('/').some((s) => s.startsWith('.'))) return null;
  const shot = path.join(repo, DIR, '.cache', 'shots', `${id}.webp`);
  if (exists(shot)) return shot;
  const file = path.join(repo, DIR, 'pages', id);
  return kindOf(file) === 'image' && exists(file) ? file : null;
}

/** Whether the dashboard lists this project. */
export const knows = (repo) => !!read()[repoOf(repo)];

/** The folders of every known design, without reading them. */
export const knownRepos = () => Object.keys(read());

function known(repo) {
  const all = read();
  if (!all[repo]) throw new TasteError(`Taste does not know ${repo}.`);
  return all;
}

/** Hides a design from the list, or brings it back. Its files are not touched. */
export function archive(repo, on = true) {
  const all = known(repo);
  if (on) all[repo].archived = now();
  else delete all[repo].archived;
  writeJSON(file(), all);
}

/** Forgets a design: it leaves the list, its files stay where they are. */
export function forget(repo) {
  const all = known(repo);
  delete all[repo];
  writeJSON(file(), all);
}

/** Where deleted things go: the Trash, so a deletion can be undone from Finder or the desktop. */
function trashDir() {
  if (process.env.TASTE_TRASH) return process.env.TASTE_TRASH;
  if (process.platform === 'darwin') return path.join(os.homedir(), '.Trash');
  if (process.platform === 'linux') return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'Trash/files');
  return path.join(HOME, 'trash');
}

/** Moves a design's taste/ folder to the Trash and forgets it. The rest of the project is left alone. */
export function trash(repo) {
  known(repo);
  const from = path.join(repo, DIR);
  if (!hasTaste(repo)) {
    forget(repo);
    return null;
  }
  const dir = trashDir();
  fs.mkdirSync(dir, { recursive: true });
  const name = `taste (${path.basename(repo)})`;
  let to = path.join(dir, name);
  for (let n = 2; exists(to); n++) to = path.join(dir, `${name} ${n}`);
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
  forget(repo);
  return to;
}

/** Adds a project to the list; `create` makes its taste/ folder when it has none. */
export function add(dir, { create = false, name } = {}) {
  const repo = repoOf(dir);
  if (!exists(repo) || !fs.statSync(repo).isDirectory()) throw new TasteError(`${repo} is not a folder.`);
  if (!hasTaste(repo)) {
    if (!create) throw new TasteError(`${path.basename(repo)} has no taste folder yet.`);
    init(repo, { name });
  }
  return remember(repo);
}
