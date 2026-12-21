import { emit } from '../store.js';

/**
 * The bridge to the agent script inside each artboard iframe. Frames may be
 * on another origin (live screens go through a proxy), so everything is
 * postMessage: the canvas asks, the frame answers.
 */
const frames = new Map(); // item id -> {iframe, pending, ready}
const waiting = new Map();
let seq = 0;

addEventListener('message', (e) => {
  const m = e.data;
  if (!m || !m.taste) return;
  const f = frames.get(m.frame);
  if (!f) return;
  if (f.pending && e.source === f.pending.contentWindow) {
    if (m.t === 'ready') {
      f.iframe = f.pending;
      f.pending = null;
      f.ready = true;
      emit('frame-layout', { id: m.frame, height: m.height, first: true, swapped: true });
    }
    return;
  }
  if (e.source !== f.iframe.contentWindow) return;
  if (m.t === 'ready' || m.t === 'layout') {
    const first = !f.ready;
    f.ready = true;
    emit('frame-layout', { id: m.frame, height: m.height, first, swapped: false });
  } else if (m.t === 'hit' || m.t === 'tree') {
    waiting.get(m.rid)?.(m);
    waiting.delete(m.rid);
  } else if (m.t === 'rects') emit('frame-rects', { id: m.frame, rects: m.rects });
  else if (m.t === 'escape') emit('frame-escape', m.frame);
  else if (m.t === 'edited') emit('frame-edited', { id: m.frame, ...m });
});

export const register = (id, iframe) => frames.set(id, { iframe, pending: null, ready: false });
export const registerPending = (id, iframe) => {
  const f = frames.get(id);
  if (f) f.pending = iframe;
  else frames.set(id, { iframe, pending: null, ready: false });
};
export const unregister = (id) => frames.delete(id);
export const isReady = (id) => !!frames.get(id)?.ready;
export const mounted = () => [...frames.keys()];
export const frameOf = (id) => frames.get(id)?.iframe;

export function send(id, msg) {
  frames.get(id)?.iframe.contentWindow?.postMessage({ taste: 1, ...msg }, '*');
}

/** Sends a question to a frame and waits for its answer, or null after `wait` ms. */
function ask(id, msg, wait = 400, raw = false) {
  if (!isReady(id)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const rid = ++seq;
    const timer = setTimeout(() => {
      waiting.delete(rid);
      resolve(null);
    }, wait);
    waiting.set(rid, (m) => {
      clearTimeout(timer);
      resolve(raw || m.t === 'tree' || m.anchor || m.html != null || m.colors ? m : null);
    });
    send(id, { ...msg, rid });
  });
}

/** Which element is at a point of the frame's viewport: `{i, anchor, rect, styles, node}` or null. */
export const hit = (id, x, y, styles = false) => ask(id, { t: 'hit', x, y, styles });

/**
 * The element a click at a point picks, as design tools choose it: `mode` is 'top', 'near', 'into' or 'deep'
 * (see frame/place.js), `from` the element picked now. Answers `{locked: true}` for a locked element, and
 * `{anchor: null}` for none.
 */
export const pickAt = (id, x, y, mode, from) => ask(id, { t: 'hit', x, y, styles: true, mode, from }, 600, true);

/** Where elements dragged to a point of the frame would land: `{drop: {at, tag, where, line, box}}` or `{drop: null}`. */
export const dropAt = (id, x, y, drag) => ask(id, { t: 'drop', x, y, drag }, 300, true);

/** The elements a box over the frame selects, at the depth of element `from` or the page's own level: `{many}`. */
export const within = (id, rect, from) => ask(id, { t: 'within', rect, from }, 800, true);

/** Several elements at once, by number `{i}` or place in the file `{at}`: `{many: [description | null]}`. */
export const many = (id, list) => ask(id, { t: 'many', list }, 1200, true);

/**
 * The same answer for an element named by number (`i`), by the offset of its tag in the file (`at`) or by
 * comment anchor; `parent` or `rel` ('next', 'prev', 'child', 'parent') then steps to a neighbour.
 */
export const pickNode = (id, { i, at, anchor, parent = false, rel }) => ask(id, { t: 'pick', i, at, anchor, parent, rel }, 1200);

/** The layers under a point, front to back: `{stack: [{i, n}]}`. */
export const stack = (id, x, y) => ask(id, { t: 'stack', x, y }, 600, true);

/** The elements built like element `i`, itself among them: `{many}`. */
export const matching = (id, i) => ask(id, { t: 'matching', i }, 1200, true);

/** The colours used inside element `i`, with the tokens that hold them: `{colors: [{value, count, tokens}]}`. */
export const colors = (id, i, tokens) => ask(id, { t: 'colors', i, tokens }, 800);

/** The layer tree of a frame: `{nodes: [{i, d, n, k, t, r, s}], truncated}`. */
export const tree = (id) => ask(id, { t: 'tree' }, 1500);

/** The markup of element `i`, without what Taste adds: `{html}`. */
export const outer = (id, i) => ask(id, { t: 'outer', i });

/** Gives the keyboard to a frame, for typing inside it. */
export function focus(id) {
  const f = frames.get(id);
  f?.iframe.focus();
  f?.iframe.contentWindow?.focus();
}
