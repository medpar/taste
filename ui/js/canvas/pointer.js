import { isTyping, toast } from '../dom.js';
import { canEdit } from '../cloud.js';
import { S, isFrame, isLocked, item, items, select, setPanel } from '../store.js';
import { commitBoxes, copyAt } from './actions.js';
import { fitNote } from './notefit.js';
import { bounds, cam, fit, panBy, refreshStageRect, stageBox, toWorld, wheelDelta, wheelZoomFactor, zoomAt } from './camera.js';
import { LOCKED, editText, setElement, setElements } from './edit.js';
import { pickUnder, pressScreen } from './press.js';
import { resizeElement } from './handles.js';
import { marquee } from './marquee.js';
import * as frames from './frames.js';
import { offsetEl, place, updateEl } from './items.js';
import { itemAction, openMenu } from './menus.js';
import { clear as clearGuides, snap } from './snap.js';
import { elOf } from './stage.js';
import { editNote, rename } from './view.js';

/** What the pointer does on the canvas: pan, zoom, move, resize, marquee, pick an element. */

/** Tools other than Select take over a press on the canvas: `toolDown.comment = (event, item) => …`. */
export const toolDown = {};

let stage;
let space = false;
let gesturing = false;
let lastPanAt = -Infinity;
let lastWheelAt = -Infinity;
let lastWheelZoom = false;
let lastPx = null;
let lastPy = null;

export function initPointer(stageEl) {
  stage = stageEl;
  stage.addEventListener('pointerdown', down);
  stage.addEventListener(
    'pointermove',
    (e) => {
      lastPx = e.clientX;
      lastPy = e.clientY;
    },
    { passive: true },
  );
  stage.addEventListener('dblclick', dbl);
  stage.addEventListener('click', (e) => {
    const b = e.target.closest('.item-act');
    if (b) itemAction(b.dataset.act, b.closest('.item')?.dataset.id);
  });
  stage.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input, textarea, [contenteditable]')) return;
    e.preventDefault();
    if (canEdit()) openMenu(e);
  });
  stage.addEventListener('wheel', wheel, { passive: false });
  // Safari and the Mac app report a trackpad pinch as gesture events.
  let scale = 1;
  let gx = 0;
  let gy = 0;
  const endGesture = () => {
    gesturing = false;
    scale = 1;
  };
  addEventListener('blur', () => {
    endGesture();
    setSpace(false);
  });
  stage.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    refreshStageRect();
    gesturing = true;
    scale = Number.isFinite(e.scale) && e.scale > 0 ? e.scale : 1;
    const r = stageBox();
    const has = Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX || e.clientY);
    gx = has ? e.clientX : lastPx ?? r.left + r.width / 2;
    gy = has ? e.clientY : lastPy ?? r.top + r.height / 2;
  });
  stage.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (!Number.isFinite(e.scale) || e.scale <= 0 || !Number.isFinite(scale) || scale <= 0) return;
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX || e.clientY)) {
      gx = e.clientX;
      gy = e.clientY;
    }
    zoomAt(gx, gy, e.scale / scale);
    scale = e.scale;
  });
  stage.addEventListener('gestureend', endGesture);
  stage.addEventListener('gesturecancel', endGesture);
}

export function setSpace(on) {
  space = on;
  stage.classList.toggle('is-space', on);
}

/** Follows one pointer until it lifts or capture is lost. */
export function track(e, { move, up }) {
  try {
    stage.setPointerCapture(e.pointerId);
  } catch {}
  let done = false;
  const onMove = (ev) => ev.pointerId === e.pointerId && move(ev);
  const onUp = (ev) => {
    if (done || ev.pointerId !== e.pointerId) return;
    done = true;
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('pointerup', onUp);
    stage.removeEventListener('pointercancel', onUp);
    stage.removeEventListener('lostpointercapture', onUp);
    try {
      if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
    } catch {}
    up?.(ev);
  };
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('lostpointercapture', onUp);
}

function down(e) {
  if (e.target.closest('.composer, .pin, .thread, .compare-bar, .compare-split, .hint, .item-act, .stage-help, .minimap, .wd, input, [contenteditable]')) return;
  refreshStageRect();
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
  if (S.tool !== 'select') return toolDown[S.tool]?.(e, it);
  if (!it) return marquee(e);
  const label = !!e.target.closest('.item-label');
  if (e.target.closest('.outline.is-picked .handle')) return resizeElement(e, it, e.target.dataset.corner, track);
  if (isFrame(it) && !label) {
    // ⌘-drag draws a box around elements inside the screen; ⌘-click picks the innermost element.
    if (e.metaKey || e.ctrlKey) return marquee(e, it);
    // The screen itself selected: a drag moves it, a click goes into it.
    const whole = S.sel.length === 1 && S.sel[0] === it.id && !S.element && !e.shiftKey;
    if (!whole && frames.isReady(it.id)) return void pressScreen(e, it, track);
  }
  if (!canEdit()) return select(e.shiftKey ? [...new Set([...S.sel, it.id])] : [it.id]);
  if (e.target.dataset.handle) return isLocked(it) ? (select([it.id]), toast(LOCKED)) : resize(e, it, e.target.dataset.handle);
  drag(e, it, label);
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
  if (e.target.closest('.composer, .thread, .menu, .dialog, .wd, [contenteditable]')) return;
  e.preventDefault();
  const now = e.timeStamp || performance.now();
  // Refresh the cached stage rect once at the start of a new wheel gesture.
  if (now - lastWheelAt > 180) refreshStageRect();
  const { dx, dy } = wheelDelta(e);
  // Avoid macOS momentum-pan events turning into sudden zooms if Command is pressed mid-flick.
  const momentumPan = e.metaKey && !e.ctrlKey && !lastWheelZoom && now - lastPanAt < 90 && (Math.abs(dx) > 0 || Math.abs(dy) < 40);
  const wantZoom = (e.ctrlKey || e.metaKey) && !momentumPan;
  lastWheelAt = now;
  lastWheelZoom = wantZoom;
  if (wantZoom) {
    // WebKit may emit wheel(ctrlKey) alongside gesturechange during a pinch.
    if (gesturing && e.ctrlKey && !e.metaKey) return;
    zoomAt(e.clientX, e.clientY, wheelZoomFactor(dy, e.deltaMode));
  } else {
    lastPanAt = now;
    if (e.shiftKey && !dx) panBy(dy, 0);
    else panBy(dx, dy);
  }
}

const boxOf = (it) => ({ x: it.x, y: it.y, w: it.w, h: it.h, z: it.z || 0 });

function drag(e, it, label = false) {
  if (e.shiftKey) return select(S.sel.includes(it.id) ? S.sel.filter((i) => i !== it.id) : [...S.sel, it.id]);
  const wasAlone = S.sel.length === 1 && S.sel[0] === it.id && !S.element;
  if (!S.sel.includes(it.id) || S.element) select([it.id]);
  // Locked items stay where they are, even as part of a selection.
  const moving = S.sel.map(item).filter((m) => m && !isLocked(m));
  const from = moving.map(boxOf);
  const selSet = new Set(S.sel);
  const others = items().filter((o) => !selSet.has(o.id));
  const box0 = bounds(moving);
  const start = toWorld(e.clientX, e.clientY);
  const guideHost = elOf(it.id)?.parentElement || null;
  let moved = false;
  let latest = null;
  let dragRaf = 0;

  const paintDrag = () => {
    dragRaf = 0;
    const ev = latest;
    if (!ev || !moving.length) return;
    const p = toWorld(ev.clientX, ev.clientY);
    if (!moved && Math.hypot(p.x - start.x, p.y - start.y) * cam.z < 4) return;
    moved = true;
    S.busy = true;
    let dx = p.x - start.x;
    let dy = p.y - start.y;
    // Hold Command to move freely, without snapping.
    if (!ev.metaKey && !ev.ctrlKey && guideHost) {
      const fix = snap({ ...box0, x: box0.x + dx, y: box0.y + dy }, others, guideHost);
      dx += fix.dx;
      dy += fix.dy;
    } else clearGuides();
    const rx = Math.round(dx);
    const ry = Math.round(dy);
    moving.forEach((m, i) => {
      m.x = from[i].x + rx;
      m.y = from[i].y + ry;
      const el = elOf(m.id);
      if (el) offsetEl(el, rx, ry);
    });
  };

  track(e, {
    move(ev) {
      latest = ev;
      if (!dragRaf) dragRaf = requestAnimationFrame(paintDrag);
    },
    up(ev) {
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        latest = ev;
        paintDrag();
      }
      clearGuides();
      if (!moved) {
        S.busy = false;
        if (isLocked(it) && label) return;
        if (wasAlone && isFrame(it) && !label) return pickUnder(it, ev).then((g) => g?.r && (setElement(it.id, g.r), setPanel('inspect')));
        if (S.sel.length > 1 || S.comment || S.element) select([it.id]);
        return;
      }
      // Option-drag leaves the originals where they were and drops copies.
      if (ev.altKey) {
        const copies = moving.map((m) => ({ id: m.id, box: boxOf(m) }));
        moving.forEach((m, i) => {
          Object.assign(m, from[i]);
          const el = elOf(m.id);
          if (el) place(el, m);
        });
        S.busy = false;
        return copyAt(copies);
      }
      moving.forEach((m) => {
        const el = elOf(m.id);
        if (el) place(el, m);
      });
      commitBoxes(moving, from, moving.length === 1 ? 'move' : `move of ${moving.length} items`);
    },
  });
}

function resize(e, it, handle) {
  const el = elOf(it.id);
  if (!el) return;
  const start = toWorld(e.clientX, e.clientY);
  const from = { w: it.w, h: it.h };
  const before = boxOf(it);
  const ratio = it.w / it.h;
  let latest = null;
  let resizeRaf = 0;
  S.busy = true;
  el.classList.add('is-resizing');

  const paintResize = () => {
    resizeRaf = 0;
    const ev = latest;
    if (!ev) return;
    const p = toWorld(ev.clientX, ev.clientY);
    it.w = Math.max(handle === 'e' ? 240 : 80, Math.round(from.w + p.x - start.x));
    if (handle === 'se') it.h = it.kind === 'image' && !ev.shiftKey ? Math.round(it.w / ratio) : Math.max(60, Math.round(from.h + p.y - start.y));
    updateEl(el, it);
    // A note cannot be made smaller than its text.
    if (it.kind === 'note' && fitNote(el, it)) updateEl(el, it);
  };

  track(e, {
    move(ev) {
      latest = ev;
      if (!resizeRaf) resizeRaf = requestAnimationFrame(paintResize);
    },
    up: (ev) => {
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        latest = ev;
        paintResize();
      }
      el.classList.remove('is-resizing');
      commitBoxes([it], [before], 'resize');
    },
  });
}

function dbl(e) {
  if (e.target.closest('.item-act')) return;
  if (S.tool !== 'select') return;
  // The press captured the pointer, so the event's own target is the stage: ask what is under the point.
  const target = document.elementFromPoint(e.clientX, e.clientY) || e.target;
  const itemEl = target?.closest?.('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  if (!it) return;
  if (target.closest('.item-label')) return rename(it);
  if (it.kind === 'note') return editNote(it);
  if (it.kind === 'image') return fit(it, { max: 2 });
  if (!isFrame(it)) return;
  // As in other design tools, a double-click goes one level into what is picked; on text in a draft it
  // retypes the text in place. Preview (P) is how you scroll and click through a screen.
  intoScreen(it, e);
}

async function intoScreen(it, e) {
  const here = S.element?.item === it.id ? S.element : null;
  if (here?.node?.text != null && !e.shiftKey && (await editText(it, e))) return;
  const g = await pickUnder(it, e, here ? 'into' : 'top');
  if (!g?.r) return;
  const el = { item: it.id, i: g.r.i, anchor: g.r.anchor, rect: g.r.rect, styles: g.r.styles, node: g.r.node };
  if (e.shiftKey && here) setElements(it.id, [...S.elements.filter((x) => x.i !== el.i), el]);
  else setElement(it.id, g.r);
  setPanel('inspect');
}
