import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dependents } from '../core/jsx.js';
import { kindOf, pagesDir } from '../core/project.js';

/**
 * Tells the canvas about files that changed, by absolute path: one `change`
 * event, and new thumbnails. The cloud copy of a shared project calls it too,
 * after a write that came from someone else.
 */
export function announce(ctx, names) {
  const root = ctx.project.root;
  const evt = { type: 'change' };
  const frames = new Set();
  let all = false;
  for (const abs of names) {
    const rel = path.relative(root, abs);
    const parts = rel.split(path.sep);
    if (rel === 'taste.json') (ctx.reload(), ctx.follow?.soon());
    else if (parts[0] === 'tokens') evt.tokens = true;
    else if (parts[0] === 'pages' && parts.length === 3 && parts[2] !== 'layout.json' && parts[2] !== 'page.json') {
      if (['html', 'jsx'].includes(kindOf(parts[2]))) {
        frames.add(`${parts[1]}/${parts[2]}`);
        ctx.versions?.changed(`${parts[1]}/${parts[2]}`);
      }
    } else if (parts[0] === 'styles' || rel.startsWith('..')) all = all || abs.endsWith('.css');
    for (const screen of dependents(abs)) frames.add(path.relative(pagesDir(ctx.project), screen).split(path.sep).join('/'));
  }
  if (all) evt.frames = 'all';
  else if (frames.size) evt.frames = [...frames];
  ctx.emit(evt);
  if (evt.tokens || all) ctx.shooter.refresh();
  else {
    for (const id of frames) ctx.shooter.request(id);
    if (names.some((n) => n.endsWith('.live.json'))) (ctx.shooter.refresh(), ctx.follow?.soon());
  }
  return evt;
}

/**
 * Watches the taste/ folder and tells the canvas what changed, in one event
 * per burst of writes: `{type: 'change', frames?: string[] | 'all', tokens?: true}`.
 * The canvas reloads its state on every change and reloads only the frames named.
 */
export function watch(ctx) {
  const root = ctx.project.root;
  const pending = new Set();
  const extraDirs = new Map(); // dir -> { watcher, files: Set<basename> }
  let timer = null;
  let maxTimer = null;

  // macOS can report one write twice, a second apart. A screen whose bytes are
  // the same as at its last event is not reloaded again.
  const seen = new Map();
  const same = (abs) => {
    const ext = path.extname(abs).toLowerCase();
    if (ext !== '.html' && ext !== '.jsx' && ext !== '.tsx') return false;
    let sum = null;
    try {
      const st = fs.statSync(abs);
      if (!st.isFile() || st.size > 2 * 1024 * 1024) return false;
      sum = crypto.createHash('sha1').update(fs.readFileSync(abs)).digest('hex');
    } catch {}
    if (sum && seen.get(abs) === sum) return true;
    if (sum) seen.set(abs, sum);
    else seen.delete(abs);
    return false;
  };

  const flush = () => {
    clearTimeout(timer);
    clearTimeout(maxTimer);
    timer = null;
    maxTimer = null;
    const names = [...pending].filter((abs) => !(abs.startsWith(path.join(root, 'pages') + path.sep) && same(abs)));
    pending.clear();
    if (!names.length) return;
    for (const abs of names) ctx.onWrite?.(abs);
    announce(ctx, names);
  };

  const touch = (abs) => {
    pending.add(abs);
    // Trailing debounce coalesces multi-file bursts, capped by maxTimer so continuous writes still propagate.
    clearTimeout(timer);
    timer = setTimeout(flush, 90);
    if (!maxTimer) maxTimer = setTimeout(flush, 350);
  };

  const main = fs.watch(root, { recursive: true }, (_evt, name) => {
    if (name?.startsWith(path.join('.cache', 'agent', 'tasks'))) return;
    if (name?.startsWith(path.join('.cache', 'agent'))) return ctx.checkAgent?.();
    if (!name || name.includes('.tmp-') || name.startsWith('.cache') || name.endsWith('.DS_Store')) return;
    touch(path.join(root, name));
  });

  /** Watches files outside taste/ by watching their parent directory (survives atomic renames, uses fewer FDs). */
  const watchInputs = (files) => {
    for (const f of files) {
      if (f.startsWith(root + path.sep)) continue;
      const dir = path.dirname(f);
      const base = path.basename(f);
      let entry = extraDirs.get(dir);
      if (!entry) {
        const set = new Set();
        try {
          const watcher = fs.watch(dir, (_e, name) => {
            if (name && set.has(name)) touch(path.join(dir, name));
          });
          entry = { watcher, files: set };
          extraDirs.set(dir, entry);
        } catch {
          continue;
        }
      }
      entry.files.add(base);
    }
  };
  watchInputs((ctx.project.config.styles || []).filter((s) => !/^https?:/.test(s)).map((s) => path.resolve(root, s)));

  return {
    watchInputs,
    close() {
      main.close();
      for (const e of extraDirs.values()) e.watcher.close();
      extraDirs.clear();
      clearTimeout(timer);
      clearTimeout(maxTimer);
    },
  };
}
