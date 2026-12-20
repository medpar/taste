import { toast } from '../dom.js';
import { S, isLocked } from '../store.js';
import { cam } from './camera.js';
import { LOCKED, write } from './edit.js';
import * as frames from './frames.js';
import { markOne } from './stage.js';

/**
 * The corners of the picked element resize it: its width and height become
 * fixed sizes, and an absolute element dragged by its top or left corner also
 * moves so the opposite corner stays put. Shift keeps the proportions.
 */
export function resizeElement(e, it, corner, track) {
  const el = S.element;
  if (!el || el.item !== it.id) return;
  if (isLocked(it)) return toast(LOCKED, { error: true });
  if (it.kind !== 'html' && it.kind !== 'jsx') return toast('Fork this live screen to change it here.');
  e.stopPropagation();
  const [x0, y0, w0, h0] = el.rect;
  const abs = !!el.node?.abs;
  const left0 = parseFloat(el.styles?.left) || 0;
  const top0 = parseFloat(el.styles?.top) || 0;
  const west = corner === 'nw' || corner === 'sw';
  const north = corner === 'nw' || corner === 'ne';
  const start = { x: e.clientX, y: e.clientY };
  let size = null;
  S.busy = true;

  const at = (ev) => {
    let dx = (ev.clientX - start.x) / cam.z;
    let dy = (ev.clientY - start.y) / cam.z;
    let w = Math.max(1, Math.round(w0 + (west ? -dx : dx)));
    let hh = Math.max(1, Math.round(h0 + (north ? -dy : dy)));
    if (ev.shiftKey && w0 && h0) {
      const k = Math.max(w / w0, hh / h0);
      w = Math.round(w0 * k);
      hh = Math.round(h0 * k);
    }
    const style = { width: `${w}px`, height: `${hh}px` };
    if (abs && west) style.left = `${Math.round(left0 + w0 - w)}px`;
    if (abs && north) style.top = `${Math.round(top0 + h0 - hh)}px`;
    return { style, rect: [west ? x0 + w0 - w : x0, north ? y0 + h0 - hh : y0, w, hh] };
  };

  track(e, {
    move(ev) {
      size = at(ev);
      frames.send(it.id, { t: 'style', i: el.i, style: size.style });
      el.rect = size.rect;
      markOne(it.id);
    },
    up() {
      S.busy = false;
      if (size) write(it, el.node, { style: size.style }, 'resize');
    },
  });
}
