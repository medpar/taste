import { h, isTyping } from '../dom.js';
import { canEdit } from '../cloud.js';
import { S, isFrame, item, items, select } from '../store.js';
import { commitBoxes, copyAt } from './actions.js';
import { bounds, cam, fit, panBy, refreshStageRect, stageBox, toWorld, wheelDelta, wheelZoomFactor, zoomAt } from './camera.js';
import { editText, pickElement } from './edit.js';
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
let gesturing = false;
let lastPanAt = -Infinity;
let lastWheelAt = -Infinity;
let lastWheelZoom = false;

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
  let gx = 0;
  let gy = 0;
  const endGesture = () => {
    gesturing = false;
    scale = 1;
  };
  stage.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    refreshStageRect();
    gesturing = true;
    scale = Number.isFinite(e.scale) && e.scale > 0 ? e.scale : 1;
    const r = stageBox();
    gx = Number.isFinite(e.clientX) && (e.clientX || e.clientY) ? e.clientX : r.left + r.width / 2;
    gy = Number.isFinite(e.clientY) && (e.clientX || e.clientY) ? e.clientY : r.top + r.height / 2;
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
  if (e.target.closest('.composer, .pin, .thread, .compare-bar, .compare-split, .hint, .item-act, .stage-help, input, [contenteditable="true"]')) return;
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
  if (e.target.closest('.composer, .thread, .menu, .dialog, [contenteditable="true"]')) return;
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

function drag(e, it) {
  if (e.shiftKey) return select(S.sel.includes(it.id) ? S.sel.filter((i) => i !== it.id) : [...S.sel, it.id]);
  const wasAlone = S.sel.length === 1 && S.sel[0] === it.id;
  if (!S.sel.includes(it.id)) select([it.id]);
  const moving = S.sel.map(item).filter(Boolean);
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
    if (!ev) return;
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
    moving.forEach((m, i) => {
      m.x = Math.round(from[i].x + dx);
      m.y = Math.round(from[i].y + dy);
      const el = elOf(m.id);
      if (el) place(el, m);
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
        if (wasAlone && isFrame(it)) return pickElement(it, ev);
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

function marquee(e) {
  const r0 = stageBox();
  const a = { x: e.clientX, y: e.clientY };
  const start = toWorld(a.x, a.y);
  const keep = e.shiftKey ? S.sel : [];
  let box = null;
  let latest = null;
  let marqueeRaf = 0;
  let lastSelKey = S.sel.join();

  const paintMarquee = () => {
    marqueeRaf = 0;
    const ev = latest;
    if (!ev) return;
    if (!box && Math.hypot(ev.clientX - a.x, ev.clientY - a.y) < 4) return;
    if (!box) stage.append((box = h('div.marquee')));
    const left = Math.min(a.x, ev.clientX) - r0.left;
    const top = Math.min(a.y, ev.clientY) - r0.top;
    box.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    box.style.width = `${Math.abs(ev.clientX - a.x)}px`;
    box.style.height = `${Math.abs(ev.clientY - a.y)}px`;
    const p = toWorld(ev.clientX, ev.clientY);
    const x0 = Math.min(start.x, p.x);
    const x1 = Math.max(start.x, p.x);
    const y0 = Math.min(start.y, p.y);
    const y1 = Math.max(start.y, p.y);
    const hit = [];
    for (const it of items()) if (it.x < x1 && it.x + it.w > x0 && it.y < y1 && it.y + it.h > y0) hit.push(it.id);
    const next = [...new Set([...keep, ...hit])];
    const nextKey = next.join();
    if (nextKey !== lastSelKey) {
      lastSelKey = nextKey;
      select(next);
    }
  };

  track(e, {
    move(ev) {
      latest = ev;
      if (!marqueeRaf) marqueeRaf = requestAnimationFrame(paintMarquee);
    },
    up(ev) {
      if (marqueeRaf) {
        cancelAnimationFrame(marqueeRaf);
        latest = ev;
        paintMarquee();
      }
      if (box) box.remove();
      else if (S.sel.length || S.comment || S.element) select(keep);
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
  if (!isFrame(it) || S.interact === it.id) return;
  // As in other design tools, a double-click goes into the screen: it picks the element under the pointer,
  // and on a draft it retypes text in place. Preview (P) is how you scroll and click through a screen.
  if (S.sel.length !== 1 || S.sel[0] !== it.id) select([it.id]);
  if (it.kind === 'html' || it.kind === 'jsx') return editText(it, e).then((ok) => ok || pickElement(it, e));
  pickElement(it, e);
}
