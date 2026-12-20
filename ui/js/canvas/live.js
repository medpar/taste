import { h } from '../dom.js';
import { PANE } from '../split/pane.js';
import { S, isFrame, items } from '../store.js';
import { cam, viewRect } from './camera.js';
import * as frames from './frames.js';

/**
 * Which artboards are live iframes and which show a thumbnail. Only those on
 * screen and large enough to read are live, ten at most (four in a split pane),
 * so a page of fifty screens costs what ten do.
 */

const MAX_LIVE = PANE ? 4 : 10; // iframes alive at once; the rest are thumbnails
const MOUNT_AT = 220; // on-screen width, in px, from which an artboard is rendered live
const UNMOUNT_AT = 150;

let els = new Map(); // item id -> element, owned by stage.js
let rects = new Map();
let pinned = null; // single active screen kept live for a tool/layer read, cleared when focus moves on

export function bindLive(elements, rectMap) {
  els = elements;
  rects = rectMap;
}

/** Lets frames go back to thumbnails once no tool needs them. */
export const releaseLive = () => {
  pinned = null;
};

/** Distance from point (cx, cy) to the nearest point of box `it` (0 when inside `it`). */
function boxDist(it, cx, cy) {
  const dx = cx < it.x ? it.x - cx : cx > it.x + it.w ? cx - (it.x + it.w) : 0;
  const dy = cy < it.y ? it.y - cy : cy > it.y + it.h ? cy - (it.y + it.h) : 0;
  return dx || dy ? Math.hypot(dx, dy) : 0;
}

/** Visible area of `it` inside viewport `v`, used as a tie-breaker when several screens overlap the center. */
function overlapArea(it, v) {
  const w = Math.min(it.x + it.w, v.x + v.w) - Math.max(it.x, v.x);
  const h = Math.min(it.y + it.h, v.y + v.h) - Math.max(it.y, v.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function thumb(el, it) {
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

export function mountFrame(el, it) {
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

export function unmount(id) {
  const el = els.get(id);
  if (!el?._frame) return;
  frames.unregister(id);
  el._frame.remove();
  el._frame = null;
  el._next?.remove();
  el._next = null;
  el.classList.remove('is-ready');
  rects.delete(id);
}

/**
 * Loads a changed screen into a second iframe behind the first and swaps them
 * when it is ready, so an edit never blanks the artboard.
 */
export function reloadFrame(id) {
  const el = els.get(id);
  if (!el?._frame) return;
  el._next?.remove();
  el._next = h('iframe.is-next', { name: id, src: el._src, title: el._frame.title, tabIndex: -1 });
  frames.registerPending(id, el._next);
  el._body.append(el._next);
}

export function swapFrame(el) {
  el._frame.remove();
  el._frame = el._next;
  el._next = null;
  el._frame.classList.remove('is-next');
}

function rankCandidates(list, v, { mountOnly = false } = {}) {
  const x0 = v.x - v.w * 0.2;
  const x1 = v.x + v.w * 1.2;
  const y0 = v.y - v.h * 0.2;
  const y1 = v.y + v.h * 1.2;
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  const candidates = [];
  for (const it of list) {
    if (!it.src) continue;
    if (it.id === pinned) {
      candidates.push(it);
      continue;
    }
    if (!(it.x < x1 && it.x + it.w > x0 && it.y < y1 && it.y + it.h > y0)) continue;
    const live = !!els.get(it.id)?._frame;
    if (mountOnly && live) continue;
    if (it.w * cam.z >= (live ? UNMOUNT_AT : MOUNT_AT) || !it.shot) candidates.push(it);
  }
  if (candidates.length > MAX_LIVE) {
    candidates.sort((a, b) => {
      const da = boxDist(a, cx, cy);
      const db = boxDist(b, cx, cy);
      if (da !== db) return da - db;
      return overlapArea(b, v) - overlapArea(a, v);
    });
    candidates.length = MAX_LIVE;
  }
  return candidates;
}

/**
 * Mounts newly zoomed-in screens eagerly while zooming (without unmounting anything mid-gesture),
 * so zooming in from overview shows crisp live DOM right away instead of a stretched thumbnail.
 */
export function lodMount() {
  const v = viewRect();
  const list = items().filter(isFrame);
  let liveCount = 0;
  for (const it of list) if (els.get(it.id)?._frame) liveCount++;
  const need = rankCandidates(list, v, { mountOnly: true });
  if (!need.length) return;
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  need.sort((a, b) => boxDist(a, cx, cy) - boxDist(b, cx, cy) || overlapArea(b, v) - overlapArea(a, v));
  for (const it of need) {
    const el = els.get(it.id);
    if (!el) continue;
    // If at capacity, only evict the farthest offscreen live frame when the user zoomed into this screen.
    if (liveCount >= MAX_LIVE) {
      let victim = null;
      let worst = -1;
      for (const other of list) {
        if (other.id === pinned || !els.get(other.id)?._frame) continue;
        const d = boxDist(other, cx, cy);
        if (d > worst) {
          worst = d;
          victim = other;
        }
      }
      if (!victim || worst <= boxDist(it, cx, cy)) break;
      unmount(victim.id);
      liveCount--;
    }
    el.classList.remove('is-offscreen');
    mountFrame(el, it);
    thumb(el, it);
    liveCount++;
  }
}

/** Decides which artboards are live. Only those on screen and large enough to read; the rest show a thumbnail. */
export function lod() {
  const v = viewRect();
  const list = items().filter(isFrame);
  const want = new Set(rankCandidates(list, v).map((it) => it.id));
  for (const it of list) {
    const el = els.get(it.id);
    if (!el) continue;
    if (want.has(it.id)) {
      el.classList.remove('is-offscreen');
      mountFrame(el, it);
    } else {
      unmount(it.id);
    }
    thumb(el, it);
  }
}

/** Keeps the one active screen live while a tool or layer inspection works in it, without leaking old screens. */
export function keepLive(id) {
  if (pinned === id && els.get(id)?._frame) return;
  pinned = id;
  const el = els.get(id);
  const it = items().find((x) => x.id === id);
  if (el && it && isFrame(it) && it.src) {
    el.classList.remove('is-offscreen');
    mountFrame(el, it);
    thumb(el, it);
  } else {
    lod();
  }
}
