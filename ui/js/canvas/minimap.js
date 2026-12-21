import { h } from '../dom.js';
import { S, emit, isFrame, items, on } from '../store.js';
import { bounds, cam, moveTo, stageBox, viewRect } from './camera.js';
import { stageEl } from './stage.js';

/**
 * The minimap, M: the whole page in a corner, with a box around what is on
 * screen. Drag it to move. Nothing is drawn while it is off.
 */

const [W, H, PAD] = [176, 116, 8];
const KEY = 'taste.minimap';
let el = null;
let view = null;
let ctx = null;
let k = 1;
let off = { x: 0, y: 0 };
let raf = 0;

export const minimapOn = () => !!el;

const world = () => {
  const b = bounds(items());
  const v = viewRect();
  if (!b) return v;
  const [x, y] = [Math.min(b.x, v.x), Math.min(b.y, v.y)];
  // The view widens the map only a little, so far-off empty canvas does not shrink the screens to dots.
  const [w, hh] = [Math.max(b.x + b.w, v.x + v.w) - x, Math.max(b.y + b.h, v.y + v.h) - y];
  return w > b.w * 3 || hh > b.h * 3 ? b : { x, y, w, h: hh };
};

function draw() {
  raf = 0;
  if (!el) return;
  const b = world();
  k = Math.min((W - PAD * 2) / b.w, (H - PAD * 2) / b.h);
  off = { x: (W - b.w * k) / 2 - b.x * k, y: (H - b.h * k) / 2 - b.y * k };
  const s = getComputedStyle(el);
  const [ink, sel, busy] = ['--ink-3', '--select', '--open'].map((p) => s.getPropertyValue(p));
  ctx.clearRect(0, 0, W, H);
  const picked = new Set(S.sel);
  const working = new Set(S.working);
  for (const it of items()) {
    ctx.globalAlpha = isFrame(it) ? 0.55 : 0.3;
    ctx.fillStyle = ink;
    if (picked.has(it.id)) (ctx.fillStyle = sel), (ctx.globalAlpha = 1);
    else if (working.has(it.id)) (ctx.fillStyle = busy), (ctx.globalAlpha = 1);
    ctx.fillRect(off.x + it.x * k, off.y + it.y * k, Math.max(1.5, it.w * k), Math.max(1.5, it.h * k));
  }
  const v = viewRect();
  view.style.transform = `translate(${off.x + v.x * k}px, ${off.y + v.y * k}px)`;
  view.style.width = `${v.w * k}px`;
  view.style.height = `${v.h * k}px`;
}
const soon = () => el && !raf && (raf = requestAnimationFrame(draw));

/** Centres the canvas on a point of the map. */
function to(e) {
  const r = el.getBoundingClientRect();
  const s = stageBox();
  const x = (e.clientX - r.left - off.x) / k;
  const y = (e.clientY - r.top - off.y) / k;
  moveTo({ x: s.width / 2 - x * cam.z, y: s.height / 2 - y * cam.z, z: cam.z }, false);
}

export function toggleMinimap(show = !el) {
  try {
    localStorage.setItem(KEY, show ? '1' : '0');
  } catch {}
  if (show === !!el) return;
  if (!show) {
    el.remove();
    el = view = ctx = null;
  } else {
    const dpr = Math.min(3, devicePixelRatio || 1);
    const canvas = h('canvas', { width: W * dpr, height: H * dpr });
    ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    view = h('i');
    el = h('div.minimap', { title: 'Minimap  M', 'aria-hidden': 'true' }, canvas, view);
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      const [k0, off0] = [k, off];
      const move = (ev) => ((k = k0), (off = off0), to(ev));
      move(e);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', () => el?.removeEventListener('pointermove', move), { once: true });
    });
    stageEl().append(el);
    draw();
  }
  emit('minimap');
}

export function initMinimap() {
  on('camera state page sel working', soon);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', soon);
  let saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {}
  if (saved === '1') toggleMinimap(true);
}
