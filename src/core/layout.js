import fs from 'node:fs';
import path from 'node:path';
import { isFrame, pagesDir } from './project.js';
import { readJSON, writeJSON } from './util.js';

const GAP = 120;
const ROW_GAP = 300;
const PER_ROW = 6;
const DEFAULT = { note: [260, 200], image: [480, 360] };

const rowLimit = (project) => PER_ROW * (project.config.viewport.width + GAP);

const file = (project, page) => path.join(pagesDir(project), page, 'layout.json');
const layoutCache = new Map(); // abs -> { ino, mtimeMs, size, value }

function cloneLayout(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = v && typeof v === 'object' ? { ...v } : v;
  return out;
}

export function readLayout(project, page) {
  const abs = file(project, page);
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    layoutCache.delete(abs);
    return {};
  }
  if (!st.isFile()) return {};
  const hit = layoutCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
    return cloneLayout(hit.value);
  }
  const value = readJSON(abs, {}) || {};
  if (layoutCache.size > 1000) layoutCache.delete(layoutCache.keys().next().value);
  layoutCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value });
  return cloneLayout(value);
}

export function writeLayout(project, page, layout) {
  const abs = file(project, page);
  layoutCache.delete(abs);
  writeJSON(abs, layout);
}

function sameBox(a, b) {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

/** Merges a patch `{file: {x?, y?, w?, h?, z?, color?, locked?} | null}` into a page's layout. Returns the new layout. */
export function patchLayout(project, page, patch) {
  const layout = readLayout(project, page);
  let changed = false;
  for (const [name, box] of Object.entries(patch)) {
    if (box === null) {
      if (name in layout) {
        delete layout[name];
        changed = true;
      }
      continue;
    }
    const prev = layout[name] || {};
    const next = { ...prev };
    for (const k of ['x', 'y', 'w', 'h', 'z', 'mw']) if (Number.isFinite(box[k])) next[k] = Math.round(box[k]);
    if (box.color) next.color = box.color;
    // Locked on the canvas: it cannot be moved, resized or deleted there. Agents may still change it.
    if (box.locked === true) next.locked = true;
    else if (box.locked === false) delete next.locked;
    if (!sameBox(prev, next)) {
      layout[name] = next;
      changed = true;
    }
  }
  if (changed) writeLayout(project, page, layout);
  return layout;
}

/**
 * Moves everything under a screen down when the screen, `oldH` tall before, has
 * grown into it. Whole rows move together and keep the gap they had. What sat on
 * the screen already, and what is locked, stays where it is.
 */
function pushDown(layout, name, oldH) {
  const a = layout[name];
  const was = a.y + oldH;
  const bottom = a.y + a.h;
  let shift = 0;
  let from = Infinity;
  for (const [other, b] of Object.entries(layout)) {
    if (other === name || b.locked || b.x >= a.x + a.w || b.x + (b.w || 0) <= a.x) continue;
    const had = b.y - was;
    const has = b.y - bottom;
    if (had < 0 || has >= Math.min(had, GAP)) continue;
    shift = Math.max(shift, Math.min(had, ROW_GAP) - has);
    from = Math.min(from, b.y);
  }
  if (!shift) return;
  // A row dragged by hand is rarely level, and a note may sit just above it: they go along.
  const top = Math.max(was, from - GAP);
  for (const b of Object.values(layout)) if (!b.locked && b.y >= top) b.y += shift;
}

/**
 * Saves the heights screens were measured at, `{file: height}`. A screen that
 * grew pushes what is under it down, so screens never cover each other.
 */
export function recordHeights(project, page, heights) {
  const layout = readLayout(project, page);
  const fixed = !!readJSON(path.join(pagesDir(project), page, 'page.json'), {})?.locked;
  const names = Object.keys(heights).filter((n) => Number.isFinite(heights[n]));
  names.sort((a, b) => (layout[a]?.y || 0) - (layout[b]?.y || 0));
  let changed = false;
  for (const name of names) {
    const box = (layout[name] ||= {});
    const oldH = box.h;
    const h = Math.round(heights[name]);
    if (oldH === h) continue;
    box.h = h;
    changed = true;
    if (!fixed && h > oldH && Number.isFinite(box.y)) pushDown(layout, name, oldH);
  }
  if (changed) writeLayout(project, page, layout);
  return layout;
}

function defaultSize(project, item) {
  if (isFrame(item.kind)) return [item.width || project.config.viewport.width, item.height || project.config.viewport.height];
  return DEFAULT[item.kind] || [320, 240];
}

/**
 * Gives every item of a page a box. Items an agent just created have none, so
 * they are placed in a row after the last one, and the layout is saved.
 */
export function withLayout(project, page) {
  const layout = readLayout(project, page.slug);
  let right = -GAP;
  let top = 0;
  let bottom = 0;
  for (const it of page.items) {
    const b = layout[it.file];
    if (b && Number.isFinite(b.x)) {
      right = Math.max(right, b.x + (b.w || 0));
      top = Math.min(top, b.y ?? 0);
      bottom = Math.max(bottom, (b.y ?? 0) + (b.h || 0));
    }
  }
  const limit = rowLimit(project);
  let dirty = false;
  for (const it of page.items) {
    let b = layout[it.file];
    if (!b || !Number.isFinite(b.x)) {
      const [w, h] = defaultSize(project, it);
      // A long import wraps into rows instead of one endless strip.
      if (right > 0 && right + GAP + w > limit) {
        right = -GAP;
        top = bottom + ROW_GAP;
      }
      b = layout[it.file] = { x: right + GAP, y: top, w, h, ...(b || {}) };
      right = b.x + b.w;
      bottom = Math.max(bottom, b.y + b.h);
      dirty = true;
    }
    // A width written in the file applies when it is new or changes; after that a resize on the canvas wins.
    if (it.width && b.mw !== it.width) {
      b.w = it.width;
      b.mw = it.width;
      dirty = true;
    }
    Object.assign(it, { x: b.x, y: b.y, w: b.w, h: b.h, z: b.z || 0, color: b.color, locked: b.locked || undefined });
  }
  const fileNames = new Set(page.items.map((i) => i.file));
  for (const name of Object.keys(layout)) {
    if (!fileNames.has(name)) {
      delete layout[name];
      dirty = true;
    }
  }
  if (dirty) writeLayout(project, page.slug, layout);
  return page;
}

/**
 * Lays the screens of a page out again in rows, in file order, each row as tall
 * as its tallest screen. Notes, reference images and locked screens stay where they are.
 * @returns {number} how many screens moved
 */
export function tidy(project, page) {
  if (page.locked) return 0;
  const layout = readLayout(project, page.slug);
  // Locked screens keep their place.
  const frames = page.items.filter((it) => isFrame(it.kind) && layout[it.file] && !layout[it.file].locked);
  if (!frames.length) return 0;
  const boxes = frames.map((it) => layout[it.file]);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const limit = x0 + rowLimit(project);
  let x = x0;
  let y = Math.min(...boxes.map((b) => b.y));
  let rowHeight = 0;
  let moved = 0;
  for (const b of boxes) {
    if (x > x0 && x + b.w > limit) {
      x = x0;
      y += rowHeight + ROW_GAP;
      rowHeight = 0;
    }
    if (b.x !== x || b.y !== y) moved++;
    b.x = x;
    b.y = y;
    x += b.w + GAP;
    rowHeight = Math.max(rowHeight, b.h || 0);
  }
  if (moved) writeLayout(project, page.slug, layout);
  return moved;
}
