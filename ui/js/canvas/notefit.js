import { api } from '../api.js';
import { canEdit } from '../cloud.js';

/**
 * A sticky note is as tall as its text needs: it grows when the text no longer
 * fits, and cannot be dragged shorter than the text. Its saved height is the
 * least it will be.
 */

/** The height the text needs, or 0 when the note is not laid out (off screen). */
export function neededHeight(el) {
  const text = el?._text;
  if (!text || !text.offsetHeight) return 0;
  const s = getComputedStyle(el._body);
  return Math.ceil(text.offsetHeight + parseFloat(s.paddingTop) + parseFloat(s.paddingBottom));
}

/** Grows the note on screen to fit its text. Returns whether its height changed. */
export function fitNote(el, it) {
  const need = neededHeight(el);
  if (!need || need <= it.h) return false;
  it.h = need;
  el.style.height = `${need}px`;
  if (el._box) el._box.h = need;
  return true;
}

const pending = new Map();
let timer = 0;

/** Saves the heights notes grew to, once, a moment after the last one. */
export function saveGrown(it) {
  if (!canEdit()) return;
  pending.set(it.file, it);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const list = [...pending.values()];
    pending.clear();
    const boxes = {};
    for (const n of list) boxes[n.file] = { x: n.x, y: n.y, w: n.w, h: n.h, z: n.z || 0 };
    await api('PUT', '/api/layout', { page: list[0].page, patch: boxes }).catch(() => {});
  }, 400);
}
