import { tidy } from '../core/layout.js';
import { isFrame } from '../core/project.js';
import { atWork } from '../core/sessions.js';
import { pagesOf } from '../server/state.js';

/**
 * Keeps pages in order after an agent: when screens came or went while it
 * worked, by a tool or as files, the gaps on those pages are closed once it is
 * done. Agents are told to do it themselves (taste_tidy); this is for when
 * they forget. A page whose screens are the same is never touched, so what the
 * person placed by hand stays.
 */

const CHANGES = new Set(['taste_create_screen', 'taste_add_live', 'taste_fork', 'taste_move_screens', 'taste_trash', 'taste_restore', 'taste_variants', 'taste_keep_variant']);
const seen = new Map(); // project root -> {pages: Map of slug -> Map of file -> place, byTool}

const read = (pages) => new Map(pages.map((p) => [p.slug, new Map(p.items.filter((i) => isFrame(i.kind)).map((i) => [i.file, `${i.x},${i.y}`]))]));

/** Notes how the pages are before the agent changes them, and whether this tool will. */
export function remember(project, tool, { again = false } = {}) {
  if (again || !seen.has(project.root)) seen.set(project.root, { pages: read(pagesOf(project)), byTool: false });
  if (CHANGES.has(tool)) seen.get(project.root).byTool = true;
}

/** Whether screens came or went. One that was renamed stands where it stood, and is no change. */
function differs(was = new Map(), now) {
  const places = (a, b) => [...a].filter(([file]) => !b.has(file)).map(([, at]) => at).sort().join(' ');
  return places(was, now) !== places(now, was);
}

/** Closes the gaps on pages whose screens changed. Returns a line for each one it moved something on. */
export function settle(project) {
  const was = seen.get(project.root);
  if (!was) return [];
  const pages = pagesOf(project);
  const now = read(pages);
  const said = [];
  for (const p of pages) {
    if (!differs(was.pages.get(p.slug), now.get(p.slug))) continue;
    const n = tidy(project, p);
    if (n) said.push(`Screens came or went on ${p.slug}, so its gaps were closed: ${n} moved.`);
  }
  remember(project, null, { again: true });
  return said;
}

/** The same when an agent goes back to waiting, or leaves, without having said it is done. */
export function settleIfChanged(project, { byTool = false } = {}) {
  if (seen.get(project.root)?.byTool || (!byTool && atWork(project))) settle(project);
}
