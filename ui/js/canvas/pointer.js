import { h, isTyping } from '../dom.js';
import { canEdit } from '../cloud.js';
import { S, isFrame, item, items, select, setPanel } from '../store.js';
import { commitBoxes, copyAt } from './actions.js';
import { bounds, cam, fit, panBy, toWorld, zoomAt } from './camera.js';
import { editText, pickElement } from './edit.js';
import * as frames from './frames.js';
import { place, updateEl } from './items.js';
import { itemAction, openMenu } from './menus.js';
import { clear as clearGuides, snap } from './snap.js';
import { elOf } from './stage.js';
import { editNote, leaveInteract, rename } from './view.js';

/** What the pointer does on the canvas: pan, zoom, move, resize, marquee, pick an element. */

/** Tools other than Select take over a press on the canvas: `toolDown.comment = (event, item) => …`. */
export const toolDown = {};

let stage;
let space = false;

export function initPointer(stageEl) {
  stage = stageEl;
  stage.addEventListener('pointerdown', down);
  stage.addEventListener('dblclick', dbl);
  stage.addEventListener('click', (e) => {
    const b = e.target.closest('.item-act');
    if (b) itemAction(b.dataset.act, b.closest('.item')?.dataset.id);
  });
  stage.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input, textarea, [contenteditable="true"]')) return;
    e.preventDefault();
    if (canEdit()) openMenu(e);
  });
  stage.addEventListener('wheel', wheel, { passive: false });
  // Safari and the Mac app report a trackpad pinch as gesture events.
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
}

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
  if (e.target.closest('.composer, .pin, .thread, .compare-bar, .compare-split, .hint, .preview-bar, .item-act, .stage-help, input, [contenteditable="true"]')) return;
  const active = document.activeElement;
  // A click on the canvas ends typing anywhere, in the panels too.
  if (active && active !== stage && (stage.contains(active) || isTyping(active))) active.blur();
  if (e.button === 1 || (e.button === 0 && (space || S.tool === 'hand'))) {
    e.preventDefault();
    return pan(e);
  }
  if (e.button !== 0) return;
  const itemEl = e.target.closest('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  // In preview, a click on the dimmed canvas goes back to editing; one on another item selects it.
  if (S.interact && !it) return leaveInteract();
  if (S.interact && it.id === S.interact) return;
  if (S.interact) leaveInteract({ stay: true });
  if (S.tool !== 'select') return toolDown[S.tool]?.(e, it);
  if (!it) return marquee(e);
  if (!canEdit()) return select(e.shiftKey ? [...new Set([...S.sel, it.id])] : [it.id]);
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

const boxOf = (it) => ({ x: it.x, y: it.y, w: it.w, h: it.h, z: it.z || 0 });

function drag(e, it) {
  if (e.shiftKey) return select(S.sel.includes(it.id) ? S.sel.filter((i) => i !== it.id) : [...S.sel, it.id]);
  const wasAlone = S.sel.length === 1 && S.sel[0] === it.id;
  if (!S.sel.includes(it.id)) select([it.id]);
  const moving = S.sel.map(item).filter(Boolean);
  const from = moving.map(boxOf);
  const others = items().filter((o) => !S.sel.includes(o.id));
  const box0 = bounds(moving);
  const start = toWorld(e.clientX, e.clientY);
  let moved = false;
  track(e, {
    move(ev) {
      const p = toWorld(ev.clientX, ev.clientY);
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * cam.z < 4) return;
      moved = true;
      S.busy = true;
      let dx = p.x - start.x;
      let dy = p.y - start.y;
      // Hold Command to move freely, without snapping.
      if (!ev.metaKey && !ev.ctrlKey) {
        const fix = snap({ ...box0, x: box0.x + dx, y: box0.y + dy }, others, elOf(it.id).parentElement);
        dx += fix.dx;
        dy += fix.dy;
      } else clearGuides();
      moving.forEach((m, i) => {
        m.x = Math.round(from[i].x + dx);
        m.y = Math.round(from[i].y + dy);
        place(elOf(m.id), m);
      });
    },
    up(ev) {
      clearGuides();
      if (!moved) {
        S.busy = false;
        if (wasAlone && isFrame(it)) return pickElement(it, ev);
        if (S.sel.length > 1 || S.comment || S.element) select([it.id]);
        return;
      }
      // Option-drag leaves the originals where they were and drops copies.
      if (ev.altKey) {
        const copies = moving.map((m) => ({ id: m.id, box: boxOf(m) }));
        moving.forEach((m, i) => {
          Object.assign(m, from[i]);
          place(elOf(m.id), m);
        });
        S.busy = false;
        return copyAt(copies);
      }
      commitBoxes(moving, from, moving.length === 1 ? 'move' : `move of ${moving.length} items`);
    },
  });
}

function resize(e, it, handle) {
  const el = elOf(it.id);
  const start = toWorld(e.clientX, e.clientY);
  const from = { w: it.w, h: it.h };
  const before = boxOf(it);
  const ratio = it.w / it.h;
  S.busy = true;
  el.classList.add('is-resizing');
  track(e, {
    move(ev) {
      const p = toWorld(ev.clientX, ev.clientY);
      it.w = Math.max(handle === 'e' ? 240 : 80, Math.round(from.w + p.x - start.x));
      if (handle === 'se') it.h = it.kind === 'image' && !ev.shiftKey ? Math.round(it.w / ratio) : Math.max(60, Math.round(from.h + p.y - start.y));
      updateEl(el, it);
    },
    up: () => {
      el.classList.remove('is-resizing');
      commitBoxes([it], [before], 'resize');
    },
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
  if (e.target.closest('.item-act, .preview-bar')) return;
  if (S.tool !== 'select') return;
  // The press captured the pointer, so the event's own target is the stage: ask what is under the point.
  const target = document.elementFromPoint(e.clientX, e.clientY) || e.target;
  const itemEl = target.closest('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  if (!it) return;
  if (target.closest('.item-label')) return rename(it);
  if (it.kind === 'note') return editNote(it);
  if (it.kind === 'image') return fit(it, { max: 2 });
  if (!isFrame(it) || S.interact === it.id) return;
  // As in other design tools, a double-click goes into the screen: it picks the element under the pointer,
  // and on a draft it retypes text in place. Preview (P) is how you scroll and click through a screen.
  if (S.sel.length !== 1 || S.sel[0] !== it.id) select([it.id]);
  if (it.kind === 'html' || it.kind === 'jsx') return editText(it, e).then((ok) => ok || pickElement(it, e));
  pickElement(it, e);
}
