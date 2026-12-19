import { S, emit } from '../store.js';

/** The camera: where the world sits in the stage and at what zoom. screen = world * z + (x, y). */
export const cam = { x: 0, y: 0, z: 1 };

const MIN = 0.03;
const MAX = 8;
const clamp = (z) => Math.min(MAX, Math.max(MIN, z));
const still = matchMedia('(prefers-reduced-motion: reduce)');

let stage;
let world;
let queued = false;
let anim = 0;
let saveTimer = 0;

export function initCamera(stageEl, worldEl) {
  stage = stageEl;
  world = worldEl;
}

const key = () => `taste.cam.${S.project?.root}.${S.page}`;

export function apply() {
  world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`;
  world.style.setProperty('--iz', 1 / cam.z);
  stage.classList.toggle('is-far', cam.z < 0.07);
  if (!queued) {
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      emit('camera');
    });
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(key(), JSON.stringify(cam));
    } catch {}
  }, 300);
}

/** Restores the camera saved for this page. Returns false when there is none. */
export function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key()));
    if (saved && Number.isFinite(saved.z)) {
      Object.assign(cam, { x: saved.x, y: saved.y, z: clamp(saved.z) });
      apply();
      return true;
    }
  } catch {}
  return false;
}

export const toWorld = (clientX, clientY) => {
  const r = stage.getBoundingClientRect();
  return { x: (clientX - r.left - cam.x) / cam.z, y: (clientY - r.top - cam.y) / cam.z };
};

/** The part of the world that is on screen. */
export const viewRect = () => {
  const r = stage.getBoundingClientRect();
  return { x: -cam.x / cam.z, y: -cam.y / cam.z, w: r.width / cam.z, h: r.height / cam.z };
};

const stop = () => cancelAnimationFrame(anim);

export function panBy(dx, dy) {
  stop();
  cam.x -= dx;
  cam.y -= dy;
  apply();
}

export function zoomAt(clientX, clientY, factor) {
  stop();
  const r = stage.getBoundingClientRect();
  const sx = clientX - r.left;
  const sy = clientY - r.top;
  const z = clamp(cam.z * factor);
  cam.x = sx - (sx - cam.x) * (z / cam.z);
  cam.y = sy - (sy - cam.y) * (z / cam.z);
  cam.z = z;
  apply();
}

export function zoomBy(factor) {
  const r = stage.getBoundingClientRect();
  const z = clamp(cam.z * factor);
  go({ x: r.width / 2 - (r.width / 2 - cam.x) * (z / cam.z), y: r.height / 2 - (r.height / 2 - cam.y) * (z / cam.z), z });
}

export function zoomTo(z) {
  zoomBy(z / cam.z);
}

function go(to, animate = true) {
  stop();
  if (!animate || still.matches) {
    Object.assign(cam, to);
    return apply();
  }
  const from = { ...cam };
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 240);
    const e = 1 - Math.pow(1 - k, 3);
    cam.z = from.z * Math.pow(to.z / from.z, e);
    cam.x = from.x + (to.x - from.x) * e;
    cam.y = from.y + (to.y - from.y) * e;
    apply();
    if (k < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}

/** Frames a world rectangle in the stage. `max` caps the zoom so a small thing is not blown up. */
/** Moves the camera to a view saved earlier, as `{x, y, z}`. */
export const moveTo = (to, animate = true) => go({ x: to.x, y: to.y, z: clamp(to.z) }, animate);

export function fit(rect, { pad = 72, max = 1, animate = true } = {}) {
  const r = stage.getBoundingClientRect();
  if (!rect || !rect.w || !rect.h || !r.width) return;
  const z = clamp(Math.min((r.width - pad * 2) / rect.w, (r.height - pad * 2) / rect.h, max));
  go({ x: (r.width - rect.w * z) / 2 - rect.x * z, y: (r.height - rect.h * z) / 2 - rect.y * z, z }, animate);
}

export function bounds(list) {
  if (!list.length) return null;
  const x = Math.min(...list.map((i) => i.x));
  const y = Math.min(...list.map((i) => i.y));
  return { x, y, w: Math.max(...list.map((i) => i.x + i.w)) - x, h: Math.max(...list.map((i) => i.y + i.h)) - y };
}
