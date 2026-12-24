/**
 * Screens in rows, as geometry only: which screens stand in the same row, and
 * where each goes so that no column or row is left empty between them. A box
 * is `{x, y, w, h}`; layout.js reads and saves them.
 */

export const GAP = 120;
export const ROW_GAP = 300;
const BESIDE = 40; // between a note and the next screen

const height = (b) => b.h || 900;
const hits = (a, b) => a.x < b.x + (b.w || 0) && b.x < a.x + (a.w || 0) && a.y < b.y + height(b) && b.y < a.y + height(a);

/** Groups boxes into rows, top to bottom, each from left to right. A row dragged by hand is rarely level: half a screen off still counts. */
export function groupRows(list, boxOf = (b) => b) {
  const rows = [];
  for (const it of [...list].sort((a, b) => boxOf(a).y - boxOf(b).y)) {
    const row = rows.at(-1);
    const first = row && boxOf(row[0]);
    if (row && boxOf(it).y - first.y < Math.min(height(first), height(boxOf(it))) / 2) row.push(it);
    else rows.push([it]);
  }
  for (const row of rows) row.sort((a, b) => boxOf(a).x - boxOf(b).x);
  return rows;
}

const distance = (a, b) => Math.hypot(Math.max(0, a.x - b.x - (b.w || 0), b.x - a.x - (a.w || 0)), Math.max(0, a.y - b.y - height(b), b.y - a.y - height(a)));

/**
 * The notes and images that go along with each screen: the ones near it, or
 * between the screens. What stands apart from all of them stays where it is.
 */
export function attach(screens, others) {
  const out = new Map(screens.map((s) => [s, []]));
  if (!screens.length) return out;
  const x0 = Math.min(...screens.map((b) => b.x));
  const y0 = Math.min(...screens.map((b) => b.y));
  const all = { x: x0, y: y0, w: Math.max(...screens.map((b) => b.x + (b.w || 0))) - x0, h: Math.max(...screens.map((b) => b.y + height(b))) - y0 };
  for (const o of others) {
    let near = null;
    let min = Infinity;
    for (const s of screens) {
      const d = distance(o, s);
      if (d < min) (min = d), (near = s);
    }
    if (min <= ROW_GAP || hits(o, all)) out.get(near).push(o);
  }
  return out;
}

/**
 * Where each box of `rows` goes: a Map of box → `{x, y}`. Rows start at `x0`,
 * or where `startOf(row, placed)` says. `along` is what goes with a box
 * (attach), which gets the room it needs; `fixed` boxes stay and are passed by.
 */
export function placeRows(rows, { x0, y0, along = new Map(), fixed = [], startOf = () => null }) {
  const placed = new Map();
  /** How far what goes along with a box reaches past each of its sides. */
  const reach = (b) => {
    const r = { left: 0, right: 0, up: 0, down: 0 };
    for (const o of along.get(b) || []) {
      r.left = Math.max(r.left, b.x - o.x);
      r.right = Math.max(r.right, o.x + (o.w || 0) - b.x - b.w);
      r.up = Math.max(r.up, b.y - o.y);
      r.down = Math.max(r.down, o.y + (o.h || 0) - b.y - height(b));
    }
    return r;
  };
  let y = y0;
  let bottom = null; // of the screens of the row above, and of what hangs below them
  for (const row of rows) {
    const reaches = row.map(reach);
    if (bottom) y = Math.max(bottom.screens + ROW_GAP, bottom.all + BESIDE + Math.max(...reaches.map((r) => r.up)));
    let x = startOf(row, placed) ?? x0;
    bottom = { screens: y, all: y };
    row.forEach((b, i) => {
      const r = reaches[i];
      if (i) x = Math.max(x + GAP, x + reaches[i - 1].right + r.left + (reaches[i - 1].right || r.left ? BESIDE : 0));
      for (let hit; (hit = fixed.find((f) => hits({ x, y, w: b.w, h: b.h }, f))); ) x = hit.x + (hit.w || 0) + GAP;
      placed.set(b, { x, y });
      x += b.w;
      bottom.screens = Math.max(bottom.screens, y + height(b));
      bottom.all = Math.max(bottom.all, y + height(b) + r.down);
    });
  }
  return placed;
}
