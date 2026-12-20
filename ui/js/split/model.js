/**
 * The tab row as data: the tabs, the one last on screen, and the splits, tabs
 * shown side by side. A split holds two to four panes, each a tab of the row
 * and in one split at most, with the share of the width each takes. The row
 * keeps a split's tabs together, in the order of its panes. The server keeps
 * the same rules (src/core/tabs.js); these functions only change the data.
 */

/** tabs: [{ repo, page, project, title, icon, live }]; active: { repo, page } | null; splits: [{ panes: [{ repo, page }], sizes: [fraction] }]. */
export const T = { tabs: [], active: null, splits: [], leaving: false };
export const MAX_PANES = 4;

export const same = (a, b) => !!a && !!b && a.repo === b.repo && a.page === b.page;
export const ref = (t) => t && { repo: t.repo, page: t.page };
export const splitOf = (tab) => (tab && T.splits.find((s) => s.panes.some((p) => same(p, tab)))) || null;
export const tabOf = (r) => T.tabs.find((t) => same(t, r)) || null;

const fit = (sizes, n) => {
  const ok = sizes.length === n && sizes.every((x) => typeof x === 'number' && x > 0);
  const sum = ok ? sizes.reduce((a, b) => a + b, 0) : 0;
  return sum > 0 ? sizes.map((x) => x / sum) : Array(n).fill(1 / n);
};

/** Puts the data back within the rules after any change. */
export function tidy() {
  const taken = [];
  T.splits = T.splits
    .map((s) => {
      const kept = s.panes.map((p, i) => ({ p: ref(p), size: s.sizes?.[i] })).filter(({ p }) => tabOf(p) && !taken.some((x) => same(x, p)) && taken.push(p));
      if (kept.length > MAX_PANES) kept.length = MAX_PANES;
      return { panes: kept.map(({ p }) => p), sizes: fit(kept.map(({ size }) => size), kept.length) };
    })
    .filter((s) => s.panes.length >= 2);
  // Each split's tabs sit together, where its first tab in the row was.
  for (const s of T.splits) {
    const members = s.panes.map(tabOf);
    const at = Math.min(...members.map((m) => T.tabs.indexOf(m)));
    const rest = T.tabs.filter((t) => !members.includes(t));
    rest.splice(T.tabs.slice(0, at).filter((t) => !members.includes(t)).length, 0, ...members);
    T.tabs = rest;
  }
}

/** Takes a tab out of its split; it stays open, just after the split. */
export function leave(tab) {
  const s = splitOf(tab);
  if (!s) return;
  const i = s.panes.findIndex((p) => same(p, tab));
  s.panes.splice(i, 1);
  s.sizes.splice(i, 1);
  const moving = tabOf(tab);
  T.tabs = T.tabs.filter((t) => t !== moving);
  T.tabs.splice(Math.max(...s.panes.map((p) => T.tabs.indexOf(tabOf(p)))) + 1, 0, moving);
  tidy();
}

/**
 * Shows `tab` beside `target` (a tab on screen, in a split or not): before or
 * after it, or in its place. A new split starts when the target has none.
 * Answers false when the split is full.
 */
export function join(tab, target, side) {
  if (!tabOf(tab) || !tabOf(target) || same(tab, target)) return false;
  const there = splitOf(target);
  if (splitOf(tab) && splitOf(tab) !== there) leave(tab);
  let s = splitOf(target);
  const member = !!s && s.panes.some((p) => same(p, tab));
  if (member && side === 'replace') {
    // Two panes of one split trade places; each place keeps its width.
    const i = s.panes.findIndex((p) => same(p, tab));
    const j = s.panes.findIndex((p) => same(p, target));
    [s.panes[i], s.panes[j]] = [s.panes[j], s.panes[i]];
    tidy();
    return true;
  }
  if (s && !member && side !== 'replace' && s.panes.length >= MAX_PANES) return false;
  if (!s) {
    s = { panes: [ref(target)], sizes: [1] };
    T.splits.push(s);
  }
  let size = 1 / (s.panes.length + (member ? 0 : 1));
  if (member) {
    // Moving a pane within its split: it keeps its width.
    const i = s.panes.findIndex((p) => same(p, tab));
    size = s.sizes[i];
    s.panes.splice(i, 1);
    s.sizes.splice(i, 1);
  }
  const at = s.panes.findIndex((p) => same(p, target));
  if (side === 'replace') s.panes[at] = ref(tab);
  else {
    if (!member) s.sizes = s.sizes.map((x) => x * (1 - size));
    s.panes.splice(side === 'before' ? at : at + 1, 0, ref(tab));
    s.sizes.splice(side === 'before' ? at : at + 1, 0, size);
  }
  // The tab joins the split's place in the row, and a tab it replaced leaves it.
  const moving = tabOf(tab);
  T.tabs = T.tabs.filter((t) => t !== moving);
  T.tabs.splice(T.tabs.indexOf(tabOf(target)) + (side === 'before' ? 0 : 1), 0, moving);
  tidy();
  return true;
}

/**
 * Moves a tab along the row to `at` (an index among the other tabs). A tab of
 * a split dropped between two of its split's tabs changes the panes' order,
 * and anywhere else leaves the split; any other tab goes round a split rather
 * than into it.
 */
export function move(tab, at) {
  const moving = tabOf(tab);
  if (!moving || T.tabs.indexOf(moving) === at) return;
  const rest = T.tabs.filter((t) => t !== moving);
  const s = splitOf(tab);
  if (!s) {
    const left = splitOf(rest[at - 1]);
    if (left && left === splitOf(rest[at])) at = Math.max(...left.panes.map((p) => rest.indexOf(tabOf(p)))) + 1;
  }
  rest.splice(at, 0, moving);
  if (s) {
    // Between two of its split's other tabs it stays in the split; at either end it leaves.
    const others = s.panes.filter((p) => !same(p, tab)).map((p) => rest.indexOf(tabOf(p)));
    if (at > Math.min(...others) && at <= Math.max(...others)) {
      const order = s.panes.map((p, i) => ({ p, size: s.sizes[i], spot: rest.indexOf(tabOf(p)) })).sort((a, b) => a.spot - b.spot);
      s.panes = order.map((o) => o.p);
      s.sizes = order.map((o) => o.size);
    } else {
      const i = s.panes.findIndex((p) => same(p, tab));
      s.panes.splice(i, 1);
      s.sizes.splice(i, 1);
    }
  }
  T.tabs = rest;
  tidy();
}
