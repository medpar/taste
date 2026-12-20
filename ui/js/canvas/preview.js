import { h } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, isFrame, item, items, on, select } from '../store.js';
import { cam, fit, moveTo, panBy, stageBox, viewRect, wheelDelta, wheelZoomFactor, zoomAt, zoomBy } from './camera.js';
import * as frames from './frames.js';
import { contentHeight, elOf, lod, paint, stageEl } from './stage.js';
import { setHint } from './view.js';
import { showShortcuts } from '../panels/shortcuts.js';

/**
 * Preview: the pointer goes into one screen, to scroll, hover and click
 * through it as in a browser. The side panels fold away, the rest of the
 * canvas dims and the screen fills the view. The toolbar says so, with the
 * way to the next screen, the zoom and the way out, so nothing covers the
 * screen itself. Leaving puts the panels and the view back as they were.
 */

let before = null;
let folded = [];
let full = false;
/** A page's height measured at its screen's own height: grown, a page sized by the window would grow with it. */
const measured = new Map();
const pageHeight = (id) => measured.get(id) ?? (contentHeight(id) || 0);
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** The screens of the page, in the order the layer list shows them. */
const screens = () => items().filter(isFrame);
const app = () => document.getElementById('app');

/** Runs `fn` once the panels have finished folding or unfolding. */
const settled = (fn) => setTimeout(() => requestAnimationFrame(fn), still.matches ? 0 : 200);

export function interact(id) {
  const it = item(id);
  if (!it || !isFrame(it)) return;
  const was = S.interact;
  if (was && was !== id) {
    frames.send(was, { t: 'motion', on: false });
    tall(was, false);
  }
  if (!was) {
    before = { ...cam };
    folded = ['left', 'right'].filter((w) => !app().classList.contains(`no-${w}`));
    for (const w of folded) app().classList.add(`no-${w}`);
  }
  S.interact = id;
  frames.send(id, { t: 'motion', on: true });
  select([id]);
  stageEl().classList.add('is-previewing');
  setHint();
  if (full) tall(id, true);
  lod();
  paint();
  emit('preview');
  if (was) frame(full ? 'width' : 'fit');
  else settled(() => S.interact === id && frame(full ? 'width' : 'fit'));
}

/** Leaves the preview. `stay` keeps the view where it is, for a click that goes on to select something. */
export function leaveInteract({ stay = false } = {}) {
  const on = stageEl().classList.contains('is-previewing');
  if (!S.interact && !on) return false;
  if (S.interact) {
    frames.send(S.interact, { t: 'motion', on: false });
    tall(S.interact, false);
  }
  S.interact = null;
  full = false;
  stageEl().classList.remove('is-previewing');
  for (const w of folded) app().classList.remove(`no-${w}`);
  folded = [];
  if (before && !stay) moveTo(before);
  before = null;
  paint();
  stageEl().focus();
  emit('preview');
  return true;
}

/** Grows a screen to the height of its page while it is in preview, or back to its own. */
function tall(id, on) {
  const el = elOf(id);
  const it = item(id);
  if (!el || !it) return;
  if (!on) {
    measured.delete(id);
    return el.classList.remove('is-full');
  }
  const height = pageHeight(id);
  measured.set(id, height);
  el.classList.toggle('is-full', height > it.h + 4);
  el.style.setProperty('--full', `${Math.max(height, it.h)}px`);
}

/**
 * Puts the screen in view: `fit` shows all of it, `width` fills the view's
 * width from its top, `actual` shows it at 100% from its top.
 */
export function frame(how = 'fit') {
  const it = item(S.interact);
  const r = stageEl().getBoundingClientRect();
  if (!it || !r.width) return;
  const height = full ? Math.max(it.h, pageHeight(it.id)) : it.h;
  if (how === 'fit') return fit({ x: it.x, y: it.y, w: it.w, h: height }, { pad: PAD, max: 1 });
  const z = how === 'actual' ? 1 : Math.min(1, (r.width - PAD * 2) / it.w);
  const x = it.w * z <= r.width - PAD * 2 ? (r.width - it.w * z) / 2 - it.x * z : PAD - it.x * z;
  // Room above for the screen's name.
  moveTo({ x, y: PAD + 20 - it.y * z, z });
}

export const isFull = () => full;

/** Whether the page runs longer than its screen, so Full page shows more. */
export const hasMore = () => {
  const it = item(S.interact);
  return !!it && pageHeight(it.id) > it.h + 4;
};

/** The page at its whole height, read by scrolling the canvas; or back to the screen's own height. */
export function toggleFull() {
  if (!S.interact) return;
  full = !full;
  tall(S.interact, full);
  frame(full ? 'width' : 'fit');
  emit('preview');
}

/** The next screen (1) or the previous one (-1), staying in preview. */
export function stepPreview(d) {
  const list = screens();
  const i = list.findIndex((x) => x.id === S.interact);
  const next = list[(i + d + list.length) % list.length];
  if (next && next.id !== S.interact) interact(next.id);
}

/** Previews the selected screen, or else the one nearest the middle of the view. */
export function previewSomething() {
  const sel = S.sel.length === 1 && item(S.sel[0]);
  if (sel && isFrame(sel)) return interact(sel.id);
  const v = viewRect();
  const mid = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
  const near = screens().sort((a, b) => dist(a, mid) - dist(b, mid))[0];
  if (near) interact(near.id);
}

const dist = (it, p) => Math.hypot(it.x + it.w / 2 - p.x, it.y + it.h / 2 - p.y);

export const canPreview = () => screens().length > 0;

/** Which screen is in preview, and where it is among the page's screens, for the toolbar. */
export function previewPlace() {
  const list = screens();
  const i = list.findIndex((x) => x.id === S.interact);
  return i < 0 ? null : { it: list[i], i, n: list.length };
}

const PAD = 40;

/**
 * The page in preview passes on what it cannot use itself: a pinch or a
 * ⌘-scroll zooms the canvas, ⌘+ ⌘− ⌘0 zoom as they do on the canvas, and a
 * scroll the page has no room for brings the rest of the screen into view,
 * when part of it is out of view, and stops at its edge.
 */
function fromFrame(m) {
  if (m.id !== S.interact) return;
  const it = item(m.id);
  if (!it) return;
  const s = stageBox();
  const left = s.left + it.x * cam.z + cam.x;
  const top = s.top + it.y * cam.z + cam.y;
  const right = left + it.w * cam.z;
  const bottom = top + it.h * cam.z;
  if (m.t === 'key') return m.key === '0' ? frame('actual') : zoomBy(m.key === '-' ? 0.8 : 1.25);
  if (m.t === 'gesture') {
    if (!Number.isFinite(m.factor) || m.factor <= 0) return;
    return zoomAt(left + (m.x || 0) * cam.z, top + (m.y || 0) * cam.z, m.factor);
  }
  const { dx: rawX, dy: rawY } = wheelDelta({ deltaX: m.dx, deltaY: m.dy, deltaMode: m.deltaMode });
  if (m.zoom) return zoomAt(left + (m.x || 0) * cam.z, top + (m.y || 0) * cam.z, wheelZoomFactor(rawY, m.deltaMode || 0));
  const toward = (d, before, after) => (d > 0 ? Math.min(d, Math.max(0, after)) : -Math.min(-d, Math.max(0, before)));
  const dx = toward(rawX, s.left + PAD - left, right - (s.right - PAD));
  const dy = toward(rawY, s.top + PAD + 20 - top, bottom - (s.bottom - PAD));
  if (dx || dy) panBy(dx, dy);
}

/** The first time a screen is selected, a line says what a click inside it and P do. */
const TIP = 'taste.tip.screen';
function firstTip() {
  const it = S.sel.length === 1 && item(S.sel[0]);
  if (!it || !isFrame(it) || S.interact || S.tool !== 'select' || localStorage.getItem(TIP)) return;
  localStorage.setItem(TIP, '1');
  const el = setHint('Click inside ', h('b', {}, it.title), ' to pick an element, or drag to move the screen. ', h('kbd', {}, 'P'), ' previews it: scroll and click as in a browser.');
  setTimeout(() => el?.isConnected && setHint(), 9000);
}

export function initPreview() {
  stageEl().append(h('button.stage-help', { title: 'Keyboard shortcuts  ?', 'aria-label': 'Keyboard shortcuts', onclick: showShortcuts }, icon('question')));
  on('sel', firstTip);
  on('frame-input', fromFrame);
  // Another tool or page ends the preview.
  on('tool', () => S.tool !== 'select' && leaveInteract({ stay: true }));
  on('page', () => leaveInteract({ stay: true }));
  // A screen deleted while in preview ends it.
  on('state', () => {
    if (!(S.interact && item(S.interact)) && stageEl().classList.contains('is-previewing')) leaveInteract({ stay: true });
  });
}
