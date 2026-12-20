import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { itemPath, kindOf, scan } from './project.js';
import { TasteError, writeFile } from './util.js';

/**
 * Earlier versions of each screen, kept in taste/.cache/history/<page>/<file>/.
 * A version is the screen as it was before a burst of edits: writes closer
 * together than GAP are one edit, so an agent rewriting a screen in ten steps
 * leaves one version, not ten. The cache is local and never committed; the
 * last commit is offered too, from git.
 */

export const GAP = 30e3;
const KEEP = 50;

const dirOf = (project, id) => path.join(project.root, '.cache', 'history', ...id.split('/'));
const extOf = (id) => path.extname(id);
const edits = (id) => ['html', 'jsx'].includes(kindOf(path.basename(id)));

function saved(project, id) {
  let names = [];
  try {
    names = fs.readdirSync(dirOf(project, id));
  } catch {}
  return names
    .map((n) => /^(\d+)\./.exec(n)?.[1])
    .filter(Boolean)
    .sort((a, b) => a - b);
}

function git(project, args) {
  try {
    return execFileSync('git', args, { cwd: project.root, encoding: 'utf8', maxBuffer: 16 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/** The screen as in the last commit, or null when it is not committed. */
function committed(project, id) {
  const rel = path.relative(project.root, itemPath(project, id)).split(path.sep).join('/');
  const text = git(project, ['show', `HEAD:./${rel}`]);
  if (text == null) return null;
  return { text, at: git(project, ['log', '-1', '--format=%cI', '--', rel])?.trim() || null };
}

/** True when a saved version file has the exact same text; size-checks first to skip reading mismatched files. */
function versionMatches(project, id, v, text, byteLen) {
  const abs = path.join(dirOf(project, id), `${v}${extOf(id)}`);
  try {
    if (fs.statSync(abs).size !== byteLen) return false;
    return fs.readFileSync(abs, 'utf8') === text;
  } catch {
    return false;
  }
}

/** Versions of a screen, newest first: `{v, at, label?}`. `head` is the last commit, when it differs from now. */
export function listVersions(project, id) {
  const current = fs.readFileSync(itemPath(project, id), 'utf8');
  const bytes = Buffer.byteLength(current);
  const list = saved(project, id)
    .reverse()
    .filter((v) => !versionMatches(project, id, v, current, bytes)) // the screen came back to it: nothing to compare
    .map((v) => ({ v, at: new Date(Number(v)).toISOString() }));
  const head = committed(project, id);
  if (head && head.text !== current) list.push({ v: 'head', at: head.at, label: 'Last commit' });
  return list;
}

export function readVersion(project, id, v) {
  if (v === 'head') {
    const head = committed(project, id);
    if (!head) throw new TasteError(`${id} is not in the last commit.`);
    return head.text;
  }
  if (!/^\d+$/.test(String(v))) throw new TasteError(`Unknown version "${v}". Run \`taste history ${id}\` to list them.`);
  try {
    return fs.readFileSync(path.join(dirOf(project, id), `${v}${extOf(id)}`), 'utf8');
  } catch {
    throw new TasteError(`${id} has no version ${v}. Run \`taste history ${id}\` to list them.`);
  }
}

/** Keeps `text` as a version, unless an earlier version already has it. */
export function keepVersion(project, id, text, at = Date.now()) {
  const list = saved(project, id);
  const last = list.at(-1);
  const bytes = Buffer.byteLength(text);
  // A screen often goes back to an earlier state (an undo, a restore): that state is kept once.
  const same = [...list].reverse().find((v) => versionMatches(project, id, v, text, bytes));
  if (same) return same;
  let v = Math.max(at, Number(last || 0) + 1);
  writeFile(path.join(dirOf(project, id), `${v}${extOf(id)}`), text);
  for (const old of list.slice(0, Math.max(0, list.length + 1 - KEEP))) fs.rmSync(path.join(dirOf(project, id), `${old}${extOf(id)}`), { force: true });
  return String(v);
}

/** Puts a version back. What the screen was a moment ago becomes a version, so a restore can be undone. */
export function restoreVersion(project, id, v) {
  const text = readVersion(project, id, v);
  const abs = itemPath(project, id);
  const kept = keepVersion(project, id, fs.readFileSync(abs, 'utf8'));
  writeFile(abs, text);
  return { id, v, kept };
}

/**
 * Follows edits while the canvas runs. It remembers each screen as last seen;
 * the first write after a quiet spell keeps that as a version.
 */
export function versionTracker(project, { eager = true } = {}) {
  const known = new Map(); // id -> {text, at}
  const read = (id) => {
    try {
      return fs.readFileSync(itemPath(project, id), 'utf8');
    } catch {
      return null;
    }
  };
  const ids = [];
  for (const p of scan(project)) for (const it of p.items) if (edits(it.id)) ids.push(it.id);
  if (eager) {
    for (const id of ids) known.set(id, { text: read(id), at: 0 });
  } else {
    // Seed snapshots off the startup hot path so opening a large project is instant.
    let i = 0;
    const step = () => {
      const batch = ids.slice(i, i + 8);
      i += 8;
      if (!batch.length) return;
      Promise.all(
        batch.map(async (id) => {
          if (known.has(id)) return;
          try {
            const text = await fs.promises.readFile(itemPath(project, id), 'utf8');
            if (!known.has(id)) known.set(id, { text, at: 0 });
          } catch {}
        }),
      ).then(() => {
        if (i < ids.length) setTimeout(step, 5).unref?.();
      });
    };
    setTimeout(step, 10).unref?.();
  }
  return {
    changed(id, now = Date.now()) {
      if (!edits(id)) return;
      const text = read(id);
      const was = known.get(id);
      if (text == null) return void known.delete(id);
      if (was?.text != null && was.text !== text && now - was.at > GAP) keepVersion(project, id, was.text, now);
      if (was?.text !== text) known.set(id, { text, at: now });
    },
  };
}
