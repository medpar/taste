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
    if (rel === 'taste.json') ctx.reload();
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
    if (names.some((n) => n.endsWith('.live.json'))) ctx.shooter.refresh();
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
  const extra = new Map();
  let timer = null;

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
    timer = null;
    const names = [...pending].filter((abs) => !(abs.startsWith(path.join(root, 'pages') + path.sep) && same(abs)));
    pending.clear();
    if (!names.length) return;
    announce(ctx, names);
  };

  const touch = (abs) => {
    // The cloud copy does not wait for the burst to end: it gathers its own, shorter.
    ctx.onWrite?.(abs);
    pending.add(abs);
    if (!timer) timer = setTimeout(flush, 90);
  };

  const main = fs.watch(root, { recursive: true }, (_evt, name) => {
    if (name?.startsWith(path.join('.cache', 'agent'))) return ctx.checkAgent?.();
    if (!name || name.includes('.tmp-') || name.startsWith('.cache') || name.endsWith('.DS_Store')) return;
    touch(path.join(root, name));
  });

  /** Watches files outside taste/ that a screen depends on: project components and stylesheets. */
  const watchInputs = (files) => {
    for (const f of files) {
      if (extra.has(f) || f.startsWith(root + path.sep)) continue;
      try {
        extra.set(f, fs.watch(f, () => touch(f)));
      } catch {}
    }
  };
  watchInputs((ctx.project.config.styles || []).filter((s) => !/^https?:/.test(s)).map((s) => path.resolve(root, s)));

  return {
    watchInputs,
    close() {
      main.close();
      for (const w of extra.values()) w.close();
      clearTimeout(timer);
    },
  };
}
