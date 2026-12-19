import { h } from '../dom.js';
import { S, commentsOf, emit, isFrame, item, items, on, select, setPanel } from '../store.js';
import { apply, bounds, cam, fit, initCamera, restore, viewRect } from './camera.js';
import * as frames from './frames.js';
import { createEl, renderMarks, updateEl } from './items.js';
import { initPointer } from './pointer.js';
import { leaveInteract } from './view.js';

/**
 * The canvas itself: keeps one element per item of the page, decides which
 * artboards are live iframes and which are thumbnails, and draws the comment
 * pins. Pointer input is in pointer.js; modes and commands are in view.js.
 */

const MAX_LIVE = 10; // iframes alive at once; the rest are thumbnails
const MOUNT_AT = 220; // on-screen width, in px, from which an artboard is rendered live
const UNMOUNT_AT = 150;

let stage;
let world;
const els = new Map(); // item id -> element
const rects = new Map(); // item id -> {comment id: [x, y, w, h]}
const heights = new Map(); // item id -> content height reported by the frame
const forced = new Set(); // frames kept live whatever the zoom (a tool is working in them)
let hover = null; // {item, rect} under the pointer in comment mode
let emptyEl = null;
let lodTimer = 0;

export const elOf = (id) => els.get(id);
export const contentHeight = (id) => heights.get(id);
export const stageEl = () => stage;
export const rectsOf = (id) => rects.get(id);

export function initStage(stageEl, worldEl) {
  stage = stageEl;
  world = worldEl;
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
    for (const t of ['select', 'comment', 'note', 'hand']) stage.classList.toggle(`tool-${t}`, S.tool === t);
    if (S.tool === 'select' || S.tool === 'hand') {
      forced.clear();
      setHover(null);
    }
    if (S.tool !== 'select') leaveInteract();
  });
  on('camera', () => {
    clearTimeout(lodTimer);
    lodTimer = setTimeout(lod, 90);
  });
  on('frame-layout', ({ id, height, first }) => {
    heights.set(id, height);
    if (first) els.get(id)?.classList.add('is-ready');
    askRects(id);
  });
  on('frame-rects', ({ id, rects: r }) => {
    rects.set(id, r);
    if (S.element?.item === id && r.$el) S.element.rect = r.$el;
    markOne(id);
  });
  on('frame-escape', () => leaveInteract());
  on('frames', (which) => {
    for (const id of frames.mounted()) {
      const it = item(id);
      if (it && it.kind !== 'live' && (which === 'all' || which.includes(id))) reloadFrame(id);
    }
  });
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
  new ResizeObserver(() => emit('camera')).observe(stage);
  apply();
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
  const single = S.sel.length === 1;
  for (const [id, el] of els) {
    const on = S.sel.includes(id);
    el.classList.toggle('is-selected', on);
    el.classList.toggle('is-single', on && single);
    el.classList.toggle('is-interactive', S.interact === id);
  }
}

/* ---------- live iframes and thumbnails ---------- */

function thumb(el, it) {
  if (!el) return;
  if (it.shot) {
    const src = `/shot/${encodeURI(it.id)}.webp?v=${it.shot}`;
    if (!el._shot) el._body.prepend((el._shot = h('img.item-shot', { draggable: false, decoding: 'async', alt: '' })));
    if (el._shot.getAttribute('src') !== src) el._shot.src = src;
  }
  const waiting = !it.shot && !el._frame;
  if (waiting && !el._wait) el._body.append((el._wait = h('div.item-wait', {}, it.error || (S.chrome ? 'Rendering' : it.title))));
  if (!waiting && el._wait) {
    el._wait.remove();
    el._wait = null;
  }
}

function mountFrame(el, it) {
  if (el._frame) {
    if (el._src !== it.src) {
      el._src = it.src;
      el._frame.src = it.src;
      frames.register(it.id, el._frame);
    }
    return;
  }
  el._src = it.src;
  el._frame = h('iframe', { name: it.id, src: it.src, title: it.title, tabIndex: -1 });
  frames.register(it.id, el._frame);
  el._body.append(el._frame);
}

function unmount(id) {
  const el = els.get(id);
  if (!el?._frame) return;
  frames.unregister(id);
  el._frame.remove();
  el._frame = null;
  el.classList.remove('is-ready');
  rects.delete(id);
  if (S.interact === id) leaveInteract();
}

function reloadFrame(id) {
  const el = els.get(id);
  if (!el?._frame) return;
  frames.register(id, el._frame);
  el._frame.src = el._src;
}

/** Decides which artboards are live. Only those on screen and large enough to read; the rest show a thumbnail. */
export function lod() {
  const v = viewRect();
  const near = (it) => it.x < v.x + v.w * 1.2 && it.x + it.w > v.x - v.w * 0.2 && it.y < v.y + v.h * 1.2 && it.y + it.h > v.y - v.h * 0.2;
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  const far = (it) => Math.hypot(it.x + it.w / 2 - cx, Math.min(Math.abs(it.y - cy), Math.abs(it.y + it.h / 2 - cy)));
  const list = items().filter(isFrame);
  const want = new Set(
    list
      .filter((it) => {
        if (!it.src) return false;
        if (S.interact === it.id || forced.has(it.id)) return true;
        if (!near(it)) return false;
        const live = !!els.get(it.id)?._frame;
        return it.w * cam.z >= (live ? UNMOUNT_AT : MOUNT_AT) || !it.shot;
      })
      .sort((a, b) => far(a) - far(b))
      .slice(0, MAX_LIVE)
      .map((it) => it.id),
  );
  for (const it of list) {
    const el = els.get(it.id);
    if (!el) continue;
    if (want.has(it.id)) mountFrame(el, it);
    else unmount(it.id);
    thumb(el, it);
  }
}

/** Keeps a frame live while a tool works in it, so it can answer hit tests. */
export function keepLive(id) {
  if (forced.has(id)) return;
  forced.add(id);
  lod();
}

/* ---------- pins and outlines ---------- */

function askRects(id) {
  if (!frames.isReady(id)) return;
  const list = commentsOf(id)
    .filter((c) => c.anchor?.tag)
    .map((c) => ({ id: c.id, anchor: c.anchor }));
  if (S.element?.item === id) list.push({ id: '$el', anchor: S.element.anchor });
  if (list.length) frames.send(id, { t: 'rects', list });
}

const onPin = (c) => {
  select([c.item], { comment: c.id });
  setPanel('comments');
};

function markOne(id) {
  const el = els.get(id);
  const it = item(id);
  if (el && it) renderMarks(el, it, { rects: rects.get(id), hover: hover?.item === id ? hover : null, onPin });
}

function marks() {
  for (const id of els.keys()) markOne(id);
}

export function setHover(next) {
  const prev = hover?.item;
  hover = next;
  if (prev && prev !== next?.item) markOne(prev);
  if (next) markOne(next.item);
}
