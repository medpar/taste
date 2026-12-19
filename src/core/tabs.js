import path from 'node:path';
import { repoOf } from './home.js';
import { DIR, HOME, isFrame, loadProject, scan } from './project.js';
import { TasteError, exists, readJSON, real, writeJSON } from './util.js';

/**
 * The tabs across the top of the canvas: the pages you have open, from any
 * project, and the one on screen. Kept for this machine in ~/.taste/tabs.json
 * as { tabs: [{ repo, page }], active: { repo, page } | null }, so every
 * canvas and the dashboard show the same row. Nothing here is part of a
 * project's files.
 */

const file = () => path.join(HOME, 'tabs.json');
const MAX = 40;

const clean = (t) => (t && typeof t.repo === 'string' && typeof t.page === 'string' && t.repo && t.page && !t.page.includes('/') ? { repo: real(path.resolve(t.repo)), page: t.page } : null);
/** Valid tabs, each once: two paths to one folder are one tab. */
function unique(list) {
  const seen = new Set();
  const key = (t) => `${t.repo}\n${t.page}`;
  return list
    .map(clean)
    .filter((t) => t && !seen.has(key(t)) && seen.add(key(t)))
    .slice(0, MAX);
}

export function readTabs() {
  const raw = readJSON(file(), {}) || {};
  return { tabs: unique(Array.isArray(raw.tabs) ? raw.tabs : []), active: clean(raw.active) };
}

/** Saves the row as the page sends it. */
export function writeTabs({ tabs = [], active = null } = {}) {
  if (!Array.isArray(tabs)) throw new TasteError('tabs must be a list.');
  const out = { tabs: unique(tabs), active: clean(active) };
  writeJSON(file(), out);
  return out;
}

/** A project's pages as a tab shows them: title, icon, and whether it is the running app. */
export function projectPages(repo) {
  const root = path.join(repoOf(repo), DIR);
  if (!exists(path.join(root, 'taste.json'))) throw new TasteError(`${repo} has no taste folder.`);
  const project = loadProject(root);
  const pages = scan(project).map((p) => {
    const frames = p.items.filter((it) => isFrame(it.kind));
    return { slug: p.slug, title: p.title, icon: p.icon, live: frames.length > 0 && frames.every((it) => it.kind === 'live') };
  });
  return { repo: project.repo, name: project.name, pages };
}

/** The row with what each tab shows. A tab whose project or page is gone is marked missing. */
export function describeTabs() {
  const { tabs, active } = readTabs();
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
    tabs: tabs.map((t) => {
      const p = of(t.repo);
      const page = p?.pages.find((x) => x.slug === t.page);
      return page ? { ...t, project: p.name, title: page.title, icon: page.icon, live: page.live } : { ...t, missing: true };
    }),
  };
}
