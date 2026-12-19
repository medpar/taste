import { emit } from '../store.js';

/**
 * The bridge to the agent script inside each artboard iframe. Frames may be
 * on another origin (live screens go through a proxy), so everything is
 * postMessage: the canvas asks, the frame answers.
 */
const frames = new Map(); // item id -> {iframe, ready}
const waiting = new Map();
let seq = 0;

addEventListener('message', (e) => {
  const m = e.data;
  if (!m || !m.taste) return;
  const f = frames.get(m.frame);
  if (!f || e.source !== f.iframe.contentWindow) return;
  if (m.t === 'ready' || m.t === 'layout') {
    const first = !f.ready;
    f.ready = true;
    emit('frame-layout', { id: m.frame, height: m.height, first });
  } else if (m.t === 'hit') {
    waiting.get(m.rid)?.(m);
    waiting.delete(m.rid);
  } else if (m.t === 'rects') emit('frame-rects', { id: m.frame, rects: m.rects });
  else if (m.t === 'escape') emit('frame-escape', m.frame);
});

export const register = (id, iframe) => frames.set(id, { iframe, ready: false });
export const unregister = (id) => frames.delete(id);
export const isReady = (id) => !!frames.get(id)?.ready;
export const mounted = () => [...frames.keys()];

export function send(id, msg) {
  frames.get(id)?.iframe.contentWindow?.postMessage({ taste: 1, ...msg }, '*');
}

/** Asks a frame which element is at a point of its viewport. Resolves to `{anchor, rect, styles}` or null. */
export function hit(id, x, y, styles = false) {
  if (!isReady(id)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const rid = ++seq;
    const timer = setTimeout(() => {
      waiting.delete(rid);
      resolve(null);
    }, 400);
    waiting.set(rid, (m) => {
      clearTimeout(timer);
      resolve(m.anchor ? m : null);
    });
    send(id, { t: 'hit', rid, x, y, styles });
  });
}
