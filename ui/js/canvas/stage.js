import { api } from '../api.js';
import { attempt, h } from '../dom.js';
import { S, commentsOf, emit, isFrame, item, items, on, select, setPanel } from '../store.js';
import { apply, bounds, cam, fit, initCamera, panBy, restore, toWorld, viewRect, zoomAt } from './camera.js';
import * as frames from './frames.js';
import { createEl, place, renderMarks, updateEl } from './items.js';

/**
 * The canvas itself: keeps one element per item of the page, decides which
 * artboards are live iframes and which are thumbnails, and turns pointer input
 * into pan, select, move and resize.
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
let space = false;
let hintEl = null;
let emptyEl = null;
let lodTimer = 0;

/** Tools other than Select take over a press on the canvas: `toolDown.comment = (event, item) => …`. */
export const toolDown = {};

export const elOf = (id) => els.get(id);
export const contentHeight = (id) => heights.get(id);
export const stageEl = () => stage;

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

  stage.addEventListener('pointerdown', down);
  stage.addEventListener('dblclick', dbl);
  stage.addEventListener('wheel', wheel, { passive: false });
  let scale = 1;
  stage.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    scale = e.scale;
  });
  stage.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, e.scale / scale);
    scale = e.scale;
  });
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

function paint() {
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
function lod() {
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

/* ---------- pointer ---------- */

export function setSpace(on) {
  space = on;
  stage.classList.toggle('is-space', on);
}

/** Follows one pointer until it lifts. */
function track(e, { move, up }) {
  stage.setPointerCapture(e.pointerId);
  const onMove = (ev) => ev.pointerId === e.pointerId && move(ev);
  const onUp = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('pointerup', onUp);
    stage.removeEventListener('pointercancel', onUp);
    if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
    up?.(ev);
  };
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
}

function down(e) {
  if (e.target.closest('.composer, .pin, input, [contenteditable="true"]')) return;
  const active = document.activeElement;
  if (active && active !== stage && stage.contains(active)) active.blur();
  if (e.button === 1 || (e.button === 0 && (space || S.tool === 'hand'))) {
    e.preventDefault();
    return pan(e);
  }
  if (e.button !== 0) return;
  const itemEl = e.target.closest('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  if (S.interact && S.interact !== it?.id) leaveInteract();
  if (S.tool !== 'select') return toolDown[S.tool]?.(e, it);
  if (!it) return marquee(e);
  if (e.target.dataset.handle) return resize(e, it, e.target.dataset.handle);
  drag(e, it);
}

function pan(e) {
  let x = e.clientX;
  let y = e.clientY;
  stage.classList.add('is-panning');
  track(e, {
    move(ev) {
      panBy(x - ev.clientX, y - ev.clientY);
      x = ev.clientX;
      y = ev.clientY;
    },
    up: () => stage.classList.remove('is-panning'),
  });
}

function wheel(e) {
  if (e.target.closest('.composer, [contenteditable="true"]')) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-30, Math.min(30, e.deltaY)) * 0.01));
  else if (e.shiftKey && !e.deltaX) panBy(e.deltaY, 0);
  else panBy(e.deltaX, e.deltaY);
}

async function savePlaces(list) {
  const patch = {};
  for (const it of list) patch[it.file] = { x: it.x, y: it.y, w: it.w, h: it.h };
  try {
    await attempt(() => api('PUT', '/api/layout', { page: S.page, patch }));
  } finally {
    S.busy = false;
  }
}

function drag(e, it) {
  if (e.shiftKey) return select(S.sel.includes(it.id) ? S.sel.filter((i) => i !== it.id) : [...S.sel, it.id]);
  const wasAlone = S.sel.length === 1 && S.sel[0] === it.id;
  if (!S.sel.includes(it.id)) select([it.id]);
  const moving = S.sel.map(item).filter(Boolean);
  const from = moving.map((m) => ({ x: m.x, y: m.y }));
  const start = toWorld(e.clientX, e.clientY);
  let moved = false;
  track(e, {
    move(ev) {
      const p = toWorld(ev.clientX, ev.clientY);
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * cam.z < 4) return;
      moved = true;
      S.busy = true;
      moving.forEach((m, i) => {
        m.x = Math.round(from[i].x + p.x - start.x);
        m.y = Math.round(from[i].y + p.y - start.y);
        place(els.get(m.id), m);
      });
    },
    up(ev) {
      if (moved) return savePlaces(moving);
      if (wasAlone && isFrame(it)) return pick(it, ev);
      if (S.sel.length > 1 || S.comment || S.element) select([it.id]);
    },
  });
}

/** A second click on a selected artboard picks the element under the pointer. */
async function pick(it, e) {
  const p = toWorld(e.clientX, e.clientY);
  const r = await frames.hit(it.id, p.x - it.x, p.y - it.y, true);
  if (!r) return select([it.id]);
  select([it.id], { element: { item: it.id, anchor: r.anchor, rect: r.rect, styles: r.styles } });
  setPanel('inspect');
}

function resize(e, it, handle) {
  const el = els.get(it.id);
  const start = toWorld(e.clientX, e.clientY);
  const from = { w: it.w, h: it.h };
  const ratio = it.w / it.h;
  S.busy = true;
  track(e, {
    move(ev) {
      const p = toWorld(ev.clientX, ev.clientY);
      it.w = Math.max(handle === 'e' ? 240 : 80, Math.round(from.w + p.x - start.x));
      if (handle === 'se') it.h = it.kind === 'image' && !ev.shiftKey ? Math.round(it.w / ratio) : Math.max(60, Math.round(from.h + p.y - start.y));
      updateEl(el, it);
    },
    up: () => savePlaces([it]),
  });
}

function marquee(e) {
  const r0 = stage.getBoundingClientRect();
  const a = { x: e.clientX, y: e.clientY };
  const start = toWorld(a.x, a.y);
  const keep = e.shiftKey ? S.sel : [];
  let box = null;
  track(e, {
    move(ev) {
      if (!box && Math.hypot(ev.clientX - a.x, ev.clientY - a.y) < 4) return;
      if (!box) stage.append((box = h('div.marquee')));
      Object.assign(box.style, {
        left: `${Math.min(a.x, ev.clientX) - r0.left}px`,
        top: `${Math.min(a.y, ev.clientY) - r0.top}px`,
        width: `${Math.abs(ev.clientX - a.x)}px`,
        height: `${Math.abs(ev.clientY - a.y)}px`,
      });
      const p = toWorld(ev.clientX, ev.clientY);
      const x0 = Math.min(start.x, p.x);
      const x1 = Math.max(start.x, p.x);
      const y0 = Math.min(start.y, p.y);
      const y1 = Math.max(start.y, p.y);
      const hit = items()
        .filter((it) => it.x < x1 && it.x + it.w > x0 && it.y < y1 && it.y + it.h > y0)
        .map((it) => it.id);
      const next = [...new Set([...keep, ...hit])];
      if (next.join() !== S.sel.join()) select(next);
    },
    up() {
      if (box) box.remove();
      else if (S.sel.length || S.comment || S.element) select(keep);
    },
  });
}

function dbl(e) {
  if (S.tool !== 'select') return;
  const itemEl = e.target.closest('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  if (!it) return;
  if (e.target.closest('.item-label')) return rename(it);
  if (it.kind === 'note') return editNote(it);
  if (it.kind === 'image') return fit(it, { max: 2 });
  interact(it.id);
}

/* ---------- modes ---------- */

export function setHint(...content) {
  hintEl?.remove();
  hintEl = null;
  if (content.length) stage.append((hintEl = h('div.hint', {}, content)));
}

/** Lets the pointer into a screen: scroll it, hover it, click through its states. */
export function interact(id) {
  const it = item(id);
  if (!it || !isFrame(it)) return;
  S.interact = id;
  select([id]);
  lod();
  paint();
  setHint('Using ', h('b', {}, it.title), '. Press Esc to return to the canvas.');
}

export function leaveInteract() {
  if (!S.interact) return false;
  S.interact = null;
  paint();
  setHint();
  stage.focus();
  return true;
}

export function rename(it) {
  const el = els.get(it.id);
  if (!el || el._label.querySelector('input')) return;
  const input = h('input', { value: it.title, 'aria-label': 'Name', spellcheck: false });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    input.replaceWith(el._name);
    if (!save || !title || title === it.title) return;
    el._name.textContent = title;
    const r = await attempt(() => api('PATCH', '/api/items', { id: it.id, title }));
    if (r?.id) select([r.id]);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  el._name.replaceWith(input);
  input.select();
}

export function editNote(it) {
  const el = els.get(it.id);
  const t = el?._text;
  if (!t || t.isContentEditable) return;
  t.contentEditable = 'plaintext-only';
  t.focus();
  getSelection().selectAllChildren(t);
  getSelection().collapseToEnd();
  const key = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') t.blur();
  };
  t.addEventListener('keydown', key);
  t.addEventListener(
    'blur',
    () => {
      t.removeEventListener('keydown', key);
      t.removeAttribute('contenteditable');
      const text = t.innerText.replace(/\n$/, '');
      if (text === it.text) return;
      it.text = text;
      attempt(() => api('PUT', '/api/note', { id: it.id, text }));
    },
    { once: true },
  );
}

/* ---------- commands the panels and keys call ---------- */

/** Brings items into view, only moving the camera when they are not already comfortably on screen. */
export function reveal(ids, { force = false } = {}) {
  const list = ids.map(item).filter(Boolean);
  const b = bounds(list);
  if (!b) return;
  const v = viewRect();
  const inside = b.x >= v.x && b.y >= v.y - 40 / cam.z && b.x + b.w <= v.x + v.w && b.y + Math.min(b.h, v.h * 0.6) <= v.y + v.h;
  const readable = b.w * cam.z >= 260;
  if (force || !inside || !readable) fit({ ...b, h: Math.min(b.h, b.w * 1.1) }, { max: 1 });
}

export const fitAll = () => fit(bounds(items()));
export const fitSelection = () => fit(bounds(S.sel.map(item).filter(Boolean)) || bounds(items()), { max: 2 });

export function nudge(dx, dy) {
  const list = S.sel.map(item).filter(Boolean);
  if (!list.length) return;
  for (const it of list) {
    it.x += dx;
    it.y += dy;
    place(els.get(it.id), it);
  }
  S.busy = true;
  clearTimeout(nudge.t);
  nudge.t = setTimeout(() => savePlaces(list), 350);
}

/** Where a new item goes: the middle of what is on screen. */
export function center() {
  const v = viewRect();
  return { x: v.x + v.w / 2, y: v.y + v.h / 2 };
}

/** Brings a comment's element into view, close enough to read. */
export function revealComment(c) {
  const it = item(c.item);
  if (!it) return;
  const r = rects.get(it.id)?.[c.id] || c.anchor?.rect || (c.anchor?.point ? [...c.anchor.point, 0, 0] : null);
  if (!r) return reveal([it.id]);
  const [x, y, w, hgt] = r;
  const v = viewRect();
  const seen = it.x + x >= v.x && it.x + x + w <= v.x + v.w && it.y + y >= v.y && it.y + y + hgt <= v.y + v.h;
  if (seen && cam.z >= 0.45) return;
  const span = Math.max(w + 280, Math.min(it.w, 960));
  fit({ x: it.x + x + w / 2 - span / 2, y: it.y + y + hgt / 2 - span * 0.3, w: span, h: span * 0.6 }, { max: 1, pad: 32 });
}
