import { h } from '../dom.js';
import { cam } from './camera.js';

/**
 * Smart guides: while items are dragged, their edges and centres snap to the
 * edges and centres of the other items on the page, and a line shows where.
 */

const NEAR = 6; // screen pixels

let layer = null;

const xs = (b) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b) => [b.y, b.y + b.h / 2, b.y + b.h];

/**
 * @param box the moving selection's box at the raw position
 * @param others boxes that stay where they are
 * @returns {{dx: number, dy: number}} the correction to apply
 */
export function snap(box, others, world) {
  const limit = NEAR / cam.z;
  let best = { x: null, y: null };
  for (const o of others) {
    for (const [axis, mine, theirs] of [
      ['x', xs(box), xs(o)],
      ['y', ys(box), ys(o)],
    ]) {
      for (const a of mine) {
        for (const b of theirs) {
          const d = b - a;
          if (Math.abs(d) <= limit && (!best[axis] || Math.abs(d) < Math.abs(best[axis].d))) best[axis] = { d, at: b, o };
        }
      }
    }
  }
  const dx = best.x?.d || 0;
  const dy = best.y?.d || 0;
  draw(world, { ...box, x: box.x + dx, y: box.y + dy }, best);
  return { dx, dy };
}

function draw(world, box, best) {
  clear();
  const lines = [];
  if (best.x) {
    const o = best.x.o;
    const y0 = Math.min(box.y, o.y);
    const y1 = Math.max(box.y + box.h, o.y + o.h);
    lines.push(h('div.guide', { style: { left: `${best.x.at}px`, top: `${y0}px`, width: 'calc(1px * var(--iz))', height: `${y1 - y0}px` } }));
  }
  if (best.y) {
    const o = best.y.o;
    const x0 = Math.min(box.x, o.x);
    const x1 = Math.max(box.x + box.w, o.x + o.w);
    lines.push(h('div.guide', { style: { top: `${best.y.at}px`, left: `${x0}px`, height: 'calc(1px * var(--iz))', width: `${x1 - x0}px` } }));
  }
  if (lines.length) world.append((layer = h('div.guides', {}, lines)));
}

export function clear() {
  layer?.remove();
  layer = null;
}
