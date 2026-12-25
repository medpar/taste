import { S, emit } from '../store.js';

/** The camera: where the world sits in the stage and at what zoom. screen = world * z + (x, y). */
export const cam = { x: 0, y: 0, z: 1 };

const MIN = 0.03;
const MAX = 8;
const FAR_AT = 0.07;
const SETTLE_MS = 140;
const clamp = (z) => Math.min(MAX, Math.max(MIN, z));
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const still = matchMedia('(prefers-reduced-motion: reduce)');

let stage;
let world;
let stageRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
let raf = 0;
let anim = 0;
let animTarget = null;
let saveTimer = 0;
let settleTimer = 0;
let lastZ = null;
let lastSettledZ = null;
let lastFar = null;
let lastSaved = '';
let moving = false;

export const isMoving = () => moving;

export function refreshStageRect() {
  if (!stage) return stageRect;
  const r = stage.getBoundingClientRect();
  stageRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  return stageRect;
}

export const stageBox = () => (stageRect.width ? stageRect : refreshStageRect());

export function initCamera(stageEl, worldEl) {
  stage = stageEl;
  world = worldEl;
  refreshStageRect();
  addEventListener('blur', () => setMoving(false));
}

const key = () => `taste.cam.${S.project?.root}.${S.page}`;

function syncSettledZoom() {
  if (!world || !finite(cam.z) || cam.z === lastSettledZ) return;
  lastSettledZ = cam.z;
  world.style.setProperty('--iz-s', String(1 / cam.z));
}

function setMoving(on) {
  if (moving === on || !stage) return;
  moving = on;
  stage.classList.toggle('is-moving', on);
  if (!on) syncSettledZoom();
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!finite(cam.x) || !finite(cam.y) || !finite(cam.z)) return;
    const raw = JSON.stringify(cam);
    if (raw === lastSaved) return;
    lastSaved = raw;
    try {
      localStorage.setItem(key(), raw);
    } catch {}
  }, 300);
}

function flush({ settled = false } = {}) {
  raf = 0;
  if (!world || !stage) return;
  if (!finite(cam.x) || !finite(cam.y) || !finite(cam.z)) return;
  // 2D translate + scale keeps .world in .stage's own layer (will-change: opacity), so WebKit and Blink
  // paint zoomed screens at full native resolution instead of stretching a 1x 3D layer bitmap.
  world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`;
  // Only update --iz when zoom actually changes; rewriting it on pure pan forces subtree style recalc.
  if (cam.z !== lastZ) {
    lastZ = cam.z;
    const iz = String(1 / cam.z);
    world.style.setProperty('--iz', iz);
    // Update layout/paint-affecting --iz-s on settle or across coarse zoom steps (~35%), not every frame.
    if (settled || !moving || lastSettledZ == null || Math.abs(Math.log(cam.z / lastSettledZ)) > 0.35) {
      lastSettledZ = cam.z;
      world.style.setProperty('--iz-s', iz);
    }
  } else if (settled) {
    syncSettledZoom();
  }
  const far = cam.z < FAR_AT;
  if (far !== lastFar) {
    lastFar = far;
    stage.classList.toggle('is-far', far);
  }
  emit('camera');
  scheduleSave();
}

function markMoving() {
  setMoving(true);
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    if (!anim) setMoving(false);
  }, SETTLE_MS);
}

function schedule() {
  markMoving();
  if (!raf) raf = requestAnimationFrame(() => flush());
}

export function apply({ immediate = false } = {}) {
  if (immediate) {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    flush({ settled: !moving && !anim });
  } else {
    schedule();
  }
}

/** Restores the camera saved for this page. Returns false when there is none. */
export function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key()));
    if (saved && finite(saved.z) && finite(saved.x) && finite(saved.y) && saved.z > 0) {
      Object.assign(cam, { x: saved.x, y: saved.y, z: clamp(saved.z) });
      lastSaved = JSON.stringify(cam);
      apply({ immediate: true });
      return true;
    }
  } catch {}
  return false;
}

export const toWorld = (clientX, clientY) => {
  const r = stageBox();
  return { x: (clientX - r.left - cam.x) / cam.z, y: (clientY - r.top - cam.y) / cam.z };
};

/** Where the camera is, or is on its way to. */
export const heading = () => animTarget || cam;

/** The part of the world that is on screen, or that `at` would show. */
export const viewRect = (at = cam) => {
  const r = stageBox();
  return { x: -at.x / at.z, y: -at.y / at.z, w: r.width / at.z, h: r.height / at.z };
};

/** Normalizes wheel deltas across pixel, line, and page modes. */
export function wheelDelta(e) {
  let dx = finite(e.deltaX) ? e.deltaX : 0;
  let dy = finite(e.deltaY) ? e.deltaY : 0;
  const mode = e.deltaMode || 0;
  if (mode === 1) {
    dx *= 32;
    dy *= 32;
  } else if (mode === 2) {
    const h = stageBox().height || 800;
    dx *= h;
    dy *= h;
  }
  return { dx: Math.max(-2000, Math.min(2000, dx)), dy: Math.max(-2000, Math.min(2000, dy)) };
}

/**
 * Converts a normalized wheel vertical delta into a smooth zoom multiplier.
 * Continuous trackpad pinches use fine log scaling; discrete mouse wheel notches
 * (~100px) map cleanly to ~1.25x, matching Cmd+/Cmd-.
 */
export function wheelZoomFactor(dy, deltaMode = 0) {
  if (!finite(dy) || dy === 0) return 1;
  const abs = Math.abs(dy);
  if (deltaMode !== 0 || (abs >= 40 && Number.isInteger(dy))) {
    const step = Math.min(22.3, abs * 0.223);
    return Math.exp(-Math.sign(dy) * step * 0.01);
  }
  return Math.exp(-Math.max(-30, Math.min(30, dy)) * 0.01);
}

const stop = () => {
  animTarget = null;
  if (!anim) return;
  cancelAnimationFrame(anim);
  anim = 0;
};

export function panBy(dx, dy) {
  if (!finite(dx) || !finite(dy) || (dx === 0 && dy === 0)) return;
  stop();
  cam.x -= dx;
  cam.y -= dy;
  schedule();
}

export function zoomAt(clientX, clientY, factor) {
  if (!finite(clientX) || !finite(clientY) || !finite(factor) || factor <= 0 || factor === 1) return;
  stop();
  const z = clamp(cam.z * factor);
  if (z === cam.z) return;
  const r = stageBox();
  const sx = clientX - r.left;
  const sy = clientY - r.top;
  const ratio = z / cam.z;
  cam.x = sx - (sx - cam.x) * ratio;
  cam.y = sy - (sy - cam.y) * ratio;
  cam.z = z;
  schedule();
}

export function zoomBy(factor) {
  if (!finite(factor) || factor <= 0) return;
  const r = stageBox();
  // Rapid Cmd+/Cmd- presses accumulate smoothly from the in-flight target instead of fighting it.
  const base = animTarget || cam;
  const z = clamp(base.z * factor);
  if (z === base.z) return;
  const ratio = z / base.z;
  go({ x: r.width / 2 - (r.width / 2 - base.x) * ratio, y: r.height / 2 - (r.height / 2 - base.y) * ratio, z });
}

export function zoomTo(z) {
  if (!finite(z) || z <= 0) return;
  const base = animTarget || cam;
  zoomBy(z / base.z);
}

function go(to, animate = true) {
  if (!finite(to.x) || !finite(to.y) || !finite(to.z) || to.z <= 0) return;
  stop();
  if (Math.abs(to.x - cam.x) < 0.01 && Math.abs(to.y - cam.y) < 0.01 && Math.abs(to.z - cam.z) < 1e-5) {
    Object.assign(cam, to);
    return apply({ immediate: true });
  }
  if (!animate || still.matches) {
    Object.assign(cam, to);
    return apply({ immediate: true });
  }
  const from = { ...cam };
  const ratio = to.z / from.z;
  const dz = to.z - from.z;
  const t0 = performance.now();
  animTarget = { ...to };
  setMoving(true);
  clearTimeout(settleTimer);
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 220);
    const e = 1 - Math.pow(1 - k, 3);
    cam.z = from.z * Math.pow(ratio, e);
    // Interpolate translation linearly in zoom so the focal point stays locked with zero curved drift.
    const u = Math.abs(dz) > 1e-6 ? (cam.z - from.z) / dz : e;
    cam.x = from.x + (to.x - from.x) * u;
    cam.y = from.y + (to.y - from.y) * u;
    flush({ settled: k >= 1 });
    if (k < 1) {
      anim = requestAnimationFrame(step);
    } else {
      anim = 0;
      animTarget = null;
      markMoving();
    }
  };
  anim = requestAnimationFrame(step);
}

/** Moves the camera to a view saved earlier, as `{x, y, z}`. */
export const moveTo = (to, animate = true) => {
  if (!to || !finite(to.x) || !finite(to.y) || !finite(to.z) || to.z <= 0) return;
  go({ x: to.x, y: to.y, z: clamp(to.z) }, animate);
};

/** Frames a world rectangle in the stage. `max` caps the zoom so a small thing is not blown up. */
export function fit(rect, { pad = 72, max = 1, animate = true } = {}) {
  const r = refreshStageRect();
  if (!rect || !rect.w || !rect.h || !r.width) return;
  const z = clamp(Math.min((r.width - pad * 2) / rect.w, (r.height - pad * 2) / rect.h, max));
  go({ x: (r.width - rect.w * z) / 2 - rect.x * z, y: (r.height - rect.h * z) / 2 - rect.y * z, z }, animate);
}

export function bounds(list) {
  if (!list.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const i of list) {
    if (i.x < x0) x0 = i.x;
    if (i.y < y0) y0 = i.y;
    if (i.x + i.w > x1) x1 = i.x + i.w;
    if (i.y + i.h > y1) y1 = i.y + i.h;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
