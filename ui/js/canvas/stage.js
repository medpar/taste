import { h } from '../dom.js';
import { wroteAt } from '../api.js';
import { S, commentsOf, emit, isFrame, item, items, on, select, setPage } from '../store.js';
import { reviewTo, stopReview } from '../panels/review.js';
import { apply, bounds, cam, fit, initCamera, refreshStageRect, restore, viewRect } from './camera.js';
import { localEdits, refreshElement } from './edit.js';
import * as frames from './frames.js';
import { createEl, renderMarks, setMeasuring, updateEl } from './items.js';
import { initPointer } from './pointer.js';
import { bindLive, keepLive, lod, reloadFrame, releaseLive, swapFrame, thumb, unmount } from './live.js';
import { themeFrame } from './theme.js';
import { placeThread } from './thread.js';
import { leaveInteract, reveal, revealNode } from './view.js';

export { keepLive, lod };

/**
 * The canvas itself: keeps one element per item of the page and draws the
 * comment pins. Which artboards are live iframes is in live.js, pointer input
 * in pointer.js, modes and commands in view.js.
 */

let stage;
let world;
const els = new Map(); // item id -> element
const rects = new Map(); // item id -> {comment id: [x, y, w, h]}
const rectsSig = new Map(); // item id -> serialized signature to avoid redundant pin rebuilds
const heights = new Map(); // item id -> content height reported by the frame
let hover = null; // {item, rect} under the pointer in comment mode
let emptyEl = null;
let lodTimer = 0;
let resizeRaf = 0;

export const elOf = (id) => els.get(id);
export const contentHeight = (id) => heights.get(id);
export const stageEl = () => stage;
export const rectsOf = (id) => rects.get(id);

export function initStage(stageEl, worldEl) {
  stage = stageEl;
  world = worldEl;
  bindLive(els, rects);
  initCamera(stage, world);

  on('state', () => {
    reconcile();
    if (firstView) frame(false);
  });
  on('page', () => {
    firstView = true;
    reconcile();
    frame(false);
  });
  on('sel', () => {
    paint();
    marks();
    for (const id of S.sel) if (S.element?.item === id) askRects(id);
  });
  on('tool', () => {
    for (const t of ['select', 'frame', 'rect', 'text', 'comment', 'note', 'hand']) stage.classList.toggle(`tool-${t}`, S.tool === t);
    if (S.tool === 'select' || S.tool === 'hand') {
      releaseLive();
      setHover(null);
    }
    if (S.tool !== 'select') leaveInteract();
  });
  on('camera', () => {
    clearTimeout(lodTimer);
    lodTimer = setTimeout(lod, 110);
  });
  on('frame-layout', ({ id, height, first, swapped }) => {
    heights.set(id, height);
    if (first) {
      const el = els.get(id);
      el?.classList.add('is-ready');
      if (swapped && el?._next) swapFrame(el);
      refreshElement(id);
      if (S.theme) themeFrame(id);
      emit('frame-ready', id);
    }
    askRects(id);
  });
  on('editing working', paint);
  // An agent asked to show something: go to its page and bring it into view.
  on('agent-focus', ({ id, page: slug, node }) => {
    if (slug && slug !== S.page) setPage(slug);
    if (id) requestAnimationFrame(() => (node ? revealNode(id, node) : (select([id]), reveal([id]))));
  });
  on('frame-rects', ({ id, rects: r }) => {
    const sig = JSON.stringify(r);
    if (rects.has(id) && rectsSig.get(id) === sig) return;
    rectsSig.set(id, sig);
    rects.set(id, r);
    if (S.element?.item === id) S.elements.forEach((e, k) => r[`$el${k}`] && (e.rect = r[`$el${k}`]));
    markOne(id);
  });
  on('frame-escape', () => leaveInteract());
  on('frames', (which) => {
    for (const id of frames.mounted()) {
      const it = item(id);
      if (it && it.kind !== 'live' && (which === 'all' || which.includes(id))) reloadFrame(id);
    }
    // A screen an agent rewrote shows it for a moment, so the change is noticed.
    if (Array.isArray(which) && Date.now() - wroteAt > 2500) for (const id of which) if (Date.now() - (localEdits.get(id) || 0) > 3000) flash(id);
  });
  // Screens an agent is done with show it, as a screen it rewrote does.
  on('working-done', (ids) => ids.forEach(flash));
  on('tokens-changed', () => {
    for (const id of frames.mounted()) frames.send(id, { t: 'tokens', v: Date.now() });
  });
  on('shot', ({ id, v }) => {
    const it = item(id);
    if (!it) return;
    it.shot = v;
    thumb(els.get(id), it);
  });

  initPointer(stage);
  new ResizeObserver(() => {
    refreshStageRect();
    if (!resizeRaf) {
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        emit('camera');
      });
    }
  }).observe(stage);
  apply({ immediate: true });
}

/* ---------- what is on the page ---------- */

let firstView = true;

/** Shows the page as it was left, or all of it the first time. */
function frame(animate) {
  if (!items().length) return;
  firstView = false;
  if (!restore()) fit(bounds(items()), { animate });
}

function reconcile() {
  const list = items();
  const keep = new Set(list.map((i) => i.id));
  for (const [id, el] of els) {
    if (keep.has(id)) continue;
    unmount(id);
    el.remove();
    els.delete(id);
    rects.delete(id);
    rectsSig.delete(id);
    heights.delete(id);
  }
  for (const it of list) {
    let el = els.get(it.id);
    if (!el) {
      el = createEl(it);
      els.set(it.id, el);
      world.append(el);
    }
    updateEl(el, it);
  }
  if (S.interact && !keep.has(S.interact)) S.interact = null;
  emptyEl?.remove();
  emptyEl = null;
  if (S.project && !list.length) {
    emptyEl = h(
      'div.stage-empty',
      {},
      h('div', {}, h('b', {}, 'Nothing on this page yet'), 'Ask your agent to bring a screen here, paste a reference image, or press N for a note. From a terminal: ', h('code', {}, 'taste add /route'), '.'),
    );
    stage.append(emptyEl);
  }
  paint();
  lod();
  marks();
  for (const id of frames.mounted()) askRects(id);
}

export function paint() {
  const selSet = new Set(S.sel);
  const workSet = new Set(S.working);
  const single = selSet.size === 1;
  for (const [id, el] of els) {
    const on = selSet.has(id);
    el.classList.toggle('is-selected', on);
    el.classList.toggle('is-single', on && single);
    el.classList.toggle('is-interactive', S.interact === id);
    el.classList.toggle('is-editing', S.editing === id);
    el.classList.toggle('is-working', workSet.has(id));
  }
}

function flash(id) {
  const el = els.get(id);
  if (!el) return;
  el.classList.remove('is-updated');
  void el.offsetWidth;
  el.classList.add('is-updated');
  clearTimeout(el._flash);
  el._flash = setTimeout(() => el.classList.remove('is-updated'), 1600);
}

/* ---------- pins and outlines ---------- */

function askRects(id) {
  if (!frames.isReady(id)) return;
  const list = commentsOf(id)
    .filter((c) => c.anchor?.tag)
    .map((c) => ({ id: c.id, anchor: c.anchor }));
  if (S.element?.item === id) S.elements.forEach((e, k) => list.push({ id: `$el${k}`, anchor: e.anchor }));
  if (list.length) frames.send(id, { t: 'rects', list });
}

// A pin opens its thread beside it on the canvas; a second click closes it. In a review, it moves the review there.
const onPin = (c) => {
  if (S.comment === c.id) return S.review ? stopReview() : select(S.sel);
  if (reviewTo(c.id)) return;
  stopReview();
  select([c.item], { comment: c.id });
};

export function markOne(id) {
  const el = els.get(id);
  const it = item(id);
  if (el && it) renderMarks(el, it, { rects: rects.get(id), hover: hover?.item === id ? hover : null, onPin });
  if (S.comment) placeThread();
}

function marks() {
  for (const id of els.keys()) markOne(id);
}

/** Option held or let go: the picked element shows its distances, or stops. */
let measured = false;
export function setMeasure(on) {
  if (measured === on) return;
  measured = on;
  setMeasuring(on);
  if (S.element) markOne(S.element.item);
}

export function setHover(next) {
  const prev = hover?.item;
  hover = next;
  if (prev && prev !== next?.item) markOne(prev);
  if (next) markOne(next.item);
}
