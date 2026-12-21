import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listComments } from './comments.js';
import { init } from './init.js';
import { CONFIG, DIR, HOME, isFrame, kindOf, loadProject, scan } from './project.js';
import { TasteError, exists, mtime, readJSON, real, writeJSON } from './util.js';

/**
 * The designs this machine knows: every project whose canvas was opened here,
 * kept in ~/.taste/projects.json as { "<project folder>": { opened, archived } }.
 * The dashboard lists them; nothing here is part of a project's files.
 */

const file = () => path.join(HOME, 'projects.json');
let listCache = null; // { path, ino, mtimeMs, size, value }

function statOf(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

/** The list, with two paths to one folder (/tmp and /private/tmp) merged into one design. */
function read() {
  const p = file();
  const st = statOf(p);
  if (!st?.isFile()) return {};
  if (listCache && listCache.path === p && st.ino > 0 && listCache.ino === st.ino && listCache.mtimeMs === st.mtimeMs && listCache.size === st.size) {
    return listCache.value;
  }
  const out = {};
  for (const [repo, entry] of Object.entries(readJSON(p, {}) || {})) {
    const key = real(repo);
    if (!out[key] || String(entry?.opened || '') > String(out[key].opened || '')) out[key] = entry;
  }
  listCache = { path: p, ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value: out };
  return out;
}

function write(all) {
  listCache = null;
  writeJSON(file(), all);
}

/** Strictly monotonic ISO timestamp so rapid consecutive opens keep deterministic ordering. */
function monotonicNow(all) {
  let max = Date.now();
  for (const entry of Object.values(all)) {
    if (!entry?.opened) continue;
    const t = Date.parse(entry.opened);
    if (Number.isFinite(t) && t >= max) max = t + 1;
  }
  return new Date(max).toISOString();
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
  const all = { ...read() };
  const fresh = dirs.map(repoOf).filter((repo) => !all[repo] && hasTaste(repo));
  for (const repo of fresh) all[repo] = { opened: null };
  if (fresh.length) write(all);
  return fresh.length;
}

/** Notes that a project was opened. Opening an archived design brings it back. */
export function remember(dir) {
  const repo = repoOf(dir);
  const all = { ...read() };
  delete all[repo];
  all[repo] = { opened: monotonicNow(all) };
  write(all);
  return repo;
}

/** A design as the dashboard shows it: name, size, when it changed, and the screen to use as its cover. */
function describe(repo, entry) {
  const base = { repo, name: path.basename(repo), opened: entry.opened || null, archived: entry.archived || null };
  if (!hasTaste(repo)) return { ...base, missing: true };
  try {
    const project = loadProject(path.join(repo, DIR));
    const pages = scan(project);
    const items = [];
    let screens = 0;
    let edited = mtime(path.join(project.root, CONFIG)) || 0;
    let frame = null;
    let frameShotMtime = 0;
    let image = null;
    const shotsDir = path.join(project.root, '.cache', 'shots');
    for (const p of pages) {
      for (const it of p.items) {
        items.push(it);
        if (it.mtime > edited) edited = it.mtime;
        if (isFrame(it.kind)) {
          screens++;
          if (!frame) {
            const sm = mtime(path.join(shotsDir, `${it.id}.webp`));
            if (sm) {
              frame = it;
              frameShotMtime = sm;
            }
          }
        } else if (!image && it.kind === 'image') {
          image = it;
        }
      }
    }
    // Use the cached comment store instead of synchronously reading and JSON-parsing every comment file.
    const open = listComments(project, { status: 'open' }).length;
    return {
      ...base,
      name: project.name,
      pages: pages.length,
      screens,
      comments: open,
      edited: edited ? new Date(edited).toISOString() : null,
      cover: frame ? { id: frame.id, v: frameShotMtime } : image ? { id: image.id, v: image.mtime } : null,
    };
  } catch (e) {
    return { ...base, error: e.message };
  }
}

/** Every known design, the most recently opened first. */
export function designs() {
  const list = Object.entries(read()).map(([repo, entry], idx) => ({ item: describe(repo, entry), idx }));
  list.sort((a, b) => {
    const ka = String(a.item.opened || a.item.edited || '');
    const kb = String(b.item.opened || b.item.edited || '');
    if (kb !== ka) return kb > ka ? 1 : -1;
    return b.idx - a.idx;
  });
  return list.map((x) => x.item);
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

const many = (repos) => (Array.isArray(repos) ? repos : [repos]);

/** The list, after checking it has every one of `repos`: one folder or several. */
function known(repos) {
  const all = { ...read() };
  for (const repo of many(repos)) if (!all[repo]) throw new TasteError(`Taste does not know ${repo}.`);
  return all;
}

/** Hides designs from the list, or brings them back: one folder or several. Their files are not touched. */
export function archive(repos, on = true) {
  const all = known(repos);
  const at = now();
  for (const repo of many(repos)) {
    const next = { ...all[repo] };
    if (on) next.archived = at;
    else delete next.archived;
    all[repo] = next;
  }
  write(all);
}

/** Forgets designs, one folder or several: they leave the list, their files stay where they are. */
export function forget(repos) {
  const all = known(repos);
  for (const repo of many(repos)) delete all[repo];
  write(all);
}

/** Where deleted things go: the Trash, so a deletion can be undone from Finder or the desktop. */
function trashDir() {
  if (process.env.TASTE_TRASH) return process.env.TASTE_TRASH;
  if (process.platform === 'darwin') return path.join(os.homedir(), '.Trash');
  if (process.platform === 'linux') return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'Trash/files');
  return path.join(HOME, 'trash');
}

/**
 * Moves a design's taste/ folder to the Trash and forgets it, and returns
 * where it went. The rest of the project is left alone. Given several, it
 * checks that it knows them all first, then returns one place for each
 * (null for a design whose folder was already gone).
 */
export function trash(repos) {
  if (Array.isArray(repos)) {
    known(repos);
    return repos.map((repo) => trash(repo));
  }
  const repo = repos;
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
