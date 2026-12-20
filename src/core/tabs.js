import fs from 'node:fs';
import path from 'node:path';
import { repoOf } from './home.js';
import { DIR, HOME, isFrame, kindOf, loadProject, pagesDir } from './project.js';
import { TasteError, exists, readJSON, real, titleFromFile, writeJSON } from './util.js';

/**
 * The tabs across the top of the canvas: the pages you have open, from any
 * project, and the one on screen. Kept for this machine in ~/.taste/tabs.json
 * as { tabs: [{ repo, page }], active: { repo, page } | null, splits }, so
 * every canvas and the dashboard show the same row. A split is tabs shown side
 * by side: { panes: [{ repo, page }], sizes: [fraction] }, two to four panes,
 * each a tab of the row and in one split at most. Nothing here is part of a
 * project's files.
 */

const file = () => path.join(HOME, 'tabs.json');
const MAX = 40;
export const MAX_PANES = 4;
const key = (t) => `${t.repo}\n${t.page}`;

const clean = (t) => (t && typeof t.repo === 'string' && typeof t.page === 'string' && t.repo && t.page && !t.page.includes('/') ? { repo: real(path.resolve(t.repo)), page: t.page } : null);
/** Valid tabs, each once: two paths to one folder are one tab. */
function unique(list) {
  const seen = new Set();
  return list
    .map(clean)
    .filter((t) => t && !seen.has(key(t)) && seen.add(key(t)))
    .slice(0, MAX);
}

/** Sizes that fit the panes: positive, adding up to one; equal when they do not fit. */
function fit(sizes, n) {
  const ok = Array.isArray(sizes) && sizes.length === n && sizes.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0);
  const sum = ok ? sizes.reduce((a, b) => a + b, 0) : 0;
  return ok && sum > 0 ? sizes.map((x) => Math.round((x / sum) * 1e4) / 1e4) : Array(n).fill(Math.round(1e4 / n) / 1e4);
}

/** Splits of tabs in the row, each tab in one split at most; a split left with one pane is no split. */
function validSplits(list, tabs) {
  if (!Array.isArray(list)) return [];
  const open = new Set(tabs.map(key));
  const taken = new Set();
  const out = [];
  for (const s of list) {
    if (!s || !Array.isArray(s.panes)) continue;
    const kept = [];
    s.panes.forEach((p, i) => {
      const t = clean(p);
      if (t && open.has(key(t)) && !taken.has(key(t)) && kept.length < MAX_PANES) kept.push({ t, size: Array.isArray(s.sizes) ? s.sizes[i] : undefined });
    });
    if (kept.length < 2) continue;
    kept.forEach(({ t }) => taken.add(key(t)));
    const panes = kept.map(({ t }) => t);
    out.push({ panes, sizes: fit(kept.map(({ size }) => size), panes.length) });
  }
  return out;
}

export function readTabs() {
  const raw = readJSON(file(), {}) || {};
  const tabs = unique(Array.isArray(raw.tabs) ? raw.tabs : []);
  return { tabs, active: clean(raw.active), splits: validSplits(raw.splits, tabs) };
}

/** Saves the row as the page sends it. */
export function writeTabs({ tabs = [], active = null, splits = [] } = {}) {
  if (!Array.isArray(tabs)) throw new TasteError('tabs must be a list.');
  const row = unique(tabs);
  const out = { tabs: row, active: clean(active), splits: validSplits(splits, row) };
  writeJSON(file(), out);
  return out;
}

/** A project's pages as a tab shows them: title, icon, and whether it is the running app. */
export function projectPages(repo) {
  const root = path.join(repoOf(repo), DIR);
  if (!exists(path.join(root, 'taste.json'))) throw new TasteError(`${repo} has no taste folder.`);
  const project = loadProject(root);
  const dir = pagesDir(project);
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {}
  const pages = [];
  for (const d of entries) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const pdir = path.join(dir, d.name);
    const meta = readJSON(path.join(pdir, 'page.json'), {}) || {};
    let frames = 0;
    let allLive = true;
    for (const f of fs.readdirSync(pdir, { withFileTypes: true })) {
      if (!f.isFile() || f.name.startsWith('.') || f.name.includes('.tmp-')) continue;
      const k = kindOf(f.name);
      if (k && isFrame(k)) {
        frames++;
        if (k !== 'live') allLive = false;
      }
    }
    pages.push({ slug: d.name, title: meta.title || titleFromFile(d.name), order: meta.order ?? 1000, icon: meta.icon || null, live: frames > 0 && allLive });
  }
  pages.sort((a, b) => a.order - b.order || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return { repo: project.repo, name: project.name, pages: pages.map(({ slug, title, icon, live }) => ({ slug, title, icon, live })) };
}

/** The row with what each tab shows. A tab whose project or page is gone is marked missing. */
export function describeTabs() {
  const { tabs, active, splits } = readTabs();
  const projects = new Map();
  const of = (repo) => {
    if (!projects.has(repo)) {
      try {
        projects.set(repo, projectPages(repo));
      } catch {
        projects.set(repo, null);
      }
    }
    return projects.get(repo);
  };
  return {
    active,
    splits,
    tabs: tabs.map((t) => {
      const p = of(t.repo);
      const page = p?.pages.find((x) => x.slug === t.page);
      return page ? { ...t, project: p.name, title: page.title, icon: page.icon, live: page.live } : { ...t, missing: true };
    }),
  };
}
