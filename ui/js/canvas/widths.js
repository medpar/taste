import { h, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S, isFrame, item, items, on } from '../store.js';
import { stageEl } from './stage.js';

/**
 * Every width, W: one screen at phone, tablet, laptop and desktop width side
 * by side, live, so a layout that breaks shows at once. Drag the edge of one
 * to try the widths between.
 */

const WIDTHS = [
  [390, 'Phone'],
  [768, 'Tablet'],
  [1024, 'Small laptop'],
  [1440, 'Desktop'],
];
let st = null; // {id, el, cols}

export const showingWidths = () => !!st;

export function closeWidths() {
  if (!st) return false;
  const { el, stop } = st;
  st = null;
  stop();
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 140);
  stageEl().focus({ preventScroll: true });
  return true;
}

export function openWidths(id = S.sel.length === 1 ? S.sel[0] : items().find(isFrame)?.id) {
  const it = item(id);
  if (!it || !isFrame(it)) return toast('Select a screen to see it at every width.');
  closeWidths();
  const row = h('div.wd-row');
  const el = h('section.wd', { 'aria-label': `${it.title} at every width`, tabIndex: -1 }, h('header.wd-bar', {}, h('b', {}, it.title), h('span', {}, 'at every width. Drag an edge to try others.'), h('button.icon-btn', { title: 'Close  Esc', 'aria-label': 'Close', onclick: closeWidths }, icon('close', 14))), row);
  const cols = WIDTHS.map(([w, name]) => column(it, w, name));
  row.append(...cols.map((c) => c.el));

  const scale = () => {
    const room = row.clientWidth - 24 * (cols.length + 1);
    const z = Math.max(0.3, Math.min(1, room / cols.reduce((n, c) => n + c.w, 0)));
    for (const c of cols) c.place(z);
  };
  const heard = (e) => {
    const c = e.data?.taste && e.data.t === 'layout' && cols.find((x) => x.frame.contentWindow === e.source);
    if (c && e.data.height) c.tall(e.data.height, e.data.width);
  };
  addEventListener('message', heard);
  const ro = new ResizeObserver(scale);
  ro.observe(row);
  st = { id: it.id, el, cols, scale, stop: () => (removeEventListener('message', heard), ro.disconnect()) };
  // Keys go on working over it; Esc closes it (keys.js).
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  // Under the bar, wherever it ends: a shared copy and a pane have no tab row, and the Mac app's is taller.
  el.style.top = `${document.getElementById('bar')?.getBoundingClientRect().bottom || 0}px`;
  document.body.append(el);
  scale();
  el.focus({ preventScroll: true });
}

function column(it, w, name) {
  const frame = h('iframe', { src: it.src, title: `${it.title}, ${name}`, tabIndex: -1 });
  const body = h('div.wd-body', {}, frame);
  const label = h('span');
  const grip = h('div.wd-grip', { title: 'Drag to change the width' });
  const el = h('figure.wd-col', {}, h('figcaption', {}, h('b', {}, name), label), body, grip);
  const c = { el, frame, w, h: 800, z: 1 };
  c.place = (z) => {
    c.z = z;
    label.textContent = String(c.w);
    frame.style.width = `${c.w}px`;
    frame.style.height = `${c.h}px`;
    frame.style.transform = `scale(${z})`;
    el.style.width = `${c.w * z}px`;
    body.style.height = `${c.h * z}px`;
  };
  c.tall = (n, wide) => {
    c.h = Math.min(12000, Math.max(400, n));
    el.classList.toggle('is-wide', wide > c.w + 1);
    c.place(c.z);
  };
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const [x0, w0] = [e.clientX, c.w];
    el.classList.add('is-dragging');
    const move = (ev) => ((c.w = Math.round(Math.max(280, Math.min(2560, w0 + (ev.clientX - x0) / c.z)))), c.place(c.z));
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', () => (grip.removeEventListener('pointermove', move), el.classList.remove('is-dragging')), { once: true });
  });
  return c;
}

export function initWidths() {
  on('frames', (ids) => st && ids.includes(st.id) && st.cols.forEach((c) => (c.frame.src = item(st.id)?.src || c.frame.src)));
  on('page', closeWidths);
  on('state', () => st && !item(st.id) && closeWidths());
}
