import { h } from '../dom.js';
import { P, emit, here, on, screen } from './state.js';

/**
 * The browser window the screen shows in. It is a real viewport: its width is
 * the page's CSS width, so media queries and wrapping behave as they would in
 * a browser, and it shows at 100% whenever it fits, so text stays sharp. When
 * it is wider than the room it scales down as one picture, never up. Phone and
 * tablet sizes have a fixed height and rounded corners; the others are as tall
 * as the room, like a browser window. Its edges drag to any size.
 */

export const SIZES = [
  { key: 'screen', label: 'Screen', icon: 'frame' },
  { key: 'desktop', label: 'Desktop', w: 1440, icon: 'monitor' },
  { key: 'laptop', label: 'Laptop', w: 1280, icon: 'monitor' },
  { key: 'tablet', label: 'Tablet', w: 834, h: 1194, icon: 'tablet' },
  { key: 'mobile', label: 'Phone', w: 390, h: 844, icon: 'phone' },
];
const PAD_X = 48;
const PAD_Y = 36;

let stage;
let device;
let view;
let readout;

export const viewBox = () => view;

/** The viewport's size in CSS pixels, and the scale it shows at. */
export function measure() {
  const r = stage.getBoundingClientRect();
  const roomW = Math.max(200, r.width - PAD_X);
  const roomH = Math.max(200, r.height - PAD_Y);
  const preset = SIZES.find((x) => x.key === P.size);
  const own = screen(here()?.id);
  const w = Math.round(P.size === 'custom' ? P.w : preset?.w || own?.w || 1440);
  const fixed = Math.round(P.size === 'custom' ? P.h : preset?.h || 0);
  const z = P.zoom === 'fit' ? Math.min(1, roomW / w, fixed ? roomH / fixed : 1) : P.zoom;
  return { w, h: fixed || Math.max(200, Math.floor(roomH / z)), z, device: !!fixed, roomW };
}

export function layout() {
  if (!stage) return;
  const m = measure();
  view.style.width = `${m.w}px`;
  view.style.height = `${m.h}px`;
  view.style.transform = m.z === 1 ? '' : `scale(${m.z})`;
  device.style.width = `${Math.round(m.w * m.z)}px`;
  device.style.height = `${Math.round(m.h * m.z)}px`;
  device.style.setProperty('--z', String(m.z));
  device.classList.toggle('is-device', m.device && m.w < 1100);
  stage.classList.toggle('is-wide', m.w * m.z > m.roomW);
  readout.textContent = `${m.w} × ${m.h}${m.z === 1 ? '' : `  ·  ${Math.round(m.z * 100)}%`}`;
  P.shown = m;
  emit('size');
}

/** Dragging an edge gives the viewport any size; it stays centred, so the right edge moves twice as far. */
function drag(e, axis) {
  e.preventDefault();
  const m = measure();
  const start = { x: e.clientX, y: e.clientY, w: m.w, h: m.h, z: m.z };
  stage.classList.add('is-sizing');
  device.setPointerCapture(e.pointerId);
  let latest = null;
  let raf = 0;
  const step = () => {
    raf = 0;
    const ev = latest;
    if (!ev) return;
    P.size = 'custom';
    if (axis !== 'y') P.w = Math.max(240, Math.round(start.w + ((ev.clientX - start.x) * 2) / start.z));
    P.h = axis === 'x' && !m.device ? 0 : Math.max(240, Math.round(start.h + (ev.clientY - start.y) / start.z));
    if (axis === 'x' && m.device) P.h = start.h;
    if (P.zoom === 'fit') P.zoom = start.z;
    layout();
  };
  const move = (ev) => {
    latest = ev;
    if (!raf) raf = requestAnimationFrame(step);
  };
  const up = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      step();
    }
    stage.classList.remove('is-sizing');
    device.removeEventListener('pointermove', move);
    emit('sized');
  };
  device.addEventListener('pointermove', move);
  device.addEventListener('pointerup', up, { once: true });
  device.addEventListener('pointercancel', up, { once: true });
}

export function mountViewport(root) {
  view = h('div.pl-view');
  readout = h('div.pl-readout');
  const edge = (cls, axis, label) => h(`div.pl-edge.${cls}`, { title: label, 'aria-hidden': 'true', onpointerdown: (e) => drag(e, axis) });
  device = h('div.pl-device', {}, view, h('div.pl-shield'), edge('is-x', 'x', 'Drag to change the width'), edge('is-y', 'y', 'Drag to change the height'), edge('is-xy', 'xy', 'Drag to change the size'), readout);
  stage = h('main.pl-stage', { 'aria-label': 'Preview' }, device);
  root.append(stage);
  let resizeRaf = 0;
  new ResizeObserver(() => {
    if (!resizeRaf) resizeRaf = requestAnimationFrame(() => ((resizeRaf = 0), layout()));
  }).observe(stage);
  on('nav', layout);
  on('working', () => device.classList.toggle('is-working', P.working));
}
