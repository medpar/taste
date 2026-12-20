import { h } from '../dom.js';
import { S, isFrame, items } from '../store.js';
import { cam, viewRect } from './camera.js';
import * as frames from './frames.js';
import { leaveInteract } from './view.js';

/**
 * Which artboards are live iframes and which show a thumbnail. Only those on
 * screen and large enough to read are live, ten at most, so a page of fifty
 * screens costs what ten do.
 */

const MAX_LIVE = 10; // iframes alive at once; the rest are thumbnails
const MOUNT_AT = 220; // on-screen width, in px, from which an artboard is rendered live
const UNMOUNT_AT = 150;

let els = new Map(); // item id -> element, owned by stage.js
let rects = new Map();
const forced = new Set(); // frames kept live whatever the zoom (a tool is working in them)

export function bindLive(elements, rectMap) {
  els = elements;
  rects = rectMap;
}

/** Lets frames go back to thumbnails once no tool needs them. */
export const releaseLive = () => forced.clear();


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
  if (S.interact === id) leaveInteract({ stay: true });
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

/** Decides which artboards are live. Only those on screen and large enough to read; the rest show a thumbnail. */
export function lod() {
  const v = viewRect();
  const x0 = v.x - v.w * 0.2;
  const x1 = v.x + v.w * 1.2;
  const y0 = v.y - v.h * 0.2;
  const y1 = v.y + v.h * 1.2;
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  const list = items().filter(isFrame);
  const candidates = [];
  for (const it of list) {
    if (!it.src) continue;
    if (S.interact === it.id || forced.has(it.id)) {
      candidates.push(it);
      continue;
    }
    if (!(it.x < x1 && it.x + it.w > x0 && it.y < y1 && it.y + it.h > y0)) continue;
    const live = !!els.get(it.id)?._frame;
    if (it.w * cam.z >= (live ? UNMOUNT_AT : MOUNT_AT) || !it.shot) candidates.push(it);
  }
  if (candidates.length > MAX_LIVE) {
    const far = (it) => Math.hypot(it.x + it.w / 2 - cx, Math.min(Math.abs(it.y - cy), Math.abs(it.y + it.h / 2 - cy)));
    candidates.sort((a, b) => far(a) - far(b));
    candidates.length = MAX_LIVE;
  }
  const want = new Set(candidates.map((it) => it.id));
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
