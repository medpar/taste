import { h } from '../dom.js';
import { cam } from './camera.js';

/**
 * Smart guides: while items are dragged, their edges and centres snap to the
 * edges and centres of the other items on the page, and a line shows where.
 */

const NEAR = 6; // screen pixels

let layer = null;
let vGuide = null;
let hGuide = null;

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
  const mineX = xs(box);
  const mineY = ys(box);
  for (const o of others) {
    const theirsX = xs(o);
    for (const a of mineX) {
      for (const b of theirsX) {
        const d = b - a;
        if (Math.abs(d) <= limit && (!best.x || Math.abs(d) < Math.abs(best.x.d))) best.x = { d, at: b, o };
      }
    }
    const theirsY = ys(o);
    for (const a of mineY) {
      for (const b of theirsY) {
        const d = b - a;
        if (Math.abs(d) <= limit && (!best.y || Math.abs(d) < Math.abs(best.y.d))) best.y = { d, at: b, o };
      }
    }
  }
  const dx = best.x?.d || 0;
  const dy = best.y?.d || 0;
  draw(world, { ...box, x: box.x + dx, y: box.y + dy }, best);
  return { dx, dy };
}

function ensureLayer(world) {
  if (layer && layer.parentElement === world) return;
  vGuide = h('div.guide', { style: { left: '0', top: '0', width: 'calc(1px * var(--iz))', display: 'none' } });
  hGuide = h('div.guide', { style: { left: '0', top: '0', height: 'calc(1px * var(--iz))', display: 'none' } });
  layer = h('div.guides', {}, vGuide, hGuide);
  world.append(layer);
}

function draw(world, box, best) {
  if (!best.x && !best.y) return clear();
  ensureLayer(world);
  if (best.x) {
    const o = best.x.o;
    const y0 = Math.min(box.y, o.y);
    const y1 = Math.max(box.y + box.h, o.y + o.h);
    vGuide.style.display = '';
    vGuide.style.transform = `translate3d(${best.x.at}px, ${y0}px, 0)`;
    vGuide.style.height = `${y1 - y0}px`;
  } else {
    vGuide.style.display = 'none';
  }
  if (best.y) {
    const o = best.y.o;
    const x0 = Math.min(box.x, o.x);
    const x1 = Math.max(box.x + box.w, o.x + o.w);
    hGuide.style.display = '';
    hGuide.style.transform = `translate3d(${x0}px, ${best.y.at}px, 0)`;
    hGuide.style.width = `${x1 - x0}px`;
  } else {
    hGuide.style.display = 'none';
  }
}

export function clear() {
  if (vGuide) vGuide.style.display = 'none';
  if (hGuide) hGuide.style.display = 'none';
}
