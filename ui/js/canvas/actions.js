import { api, load } from '../api.js';
import { attempt, toast } from '../dom.js';
import { record } from '../history.js';
import { S, isLocked, item, items, select } from '../store.js';
import { bounds } from './camera.js';
import { place } from './items.js';
import { elOf } from './stage.js';
import { center } from './view.js';

/**
 * Commands on canvas items, each recorded for undo: move, delete, duplicate,
 * copy and paste, align, order, rename, new screens.
 */

const boxOf = (it) => ({ x: it.x, y: it.y, w: it.w, h: it.h, z: it.z || 0 });
const putBoxes = (pageSlug, boxes) => api('PUT', '/api/layout', { page: pageSlug, patch: boxes });

/** Saves where items are now, and how to put them back. `before` is a list of boxes in the same order. */
export async function commitBoxes(list, before, label = 'move') {
  if (!list.length) return;
  const pageSlug = list[0].page;
  const after = Object.fromEntries(list.map((it) => [it.file, boxOf(it)]));
  const prior = Object.fromEntries(list.map((it, i) => [it.file, before[i]]));
  S.busy = true;
  try {
    await attempt(() => putBoxes(pageSlug, after));
  } finally {
    S.busy = false;
  }
  record({ label, undo: () => putBoxes(pageSlug, prior), redo: () => putBoxes(pageSlug, after) });
}

/** Moves items in place on screen and saves them once, as one change. */
export async function setBoxes(list, next, label) {
  const before = list.map(boxOf);
  list.forEach((it, i) => {
    Object.assign(it, next[i]);
    place(elOf(it.id), it);
  });
  await commitBoxes(list, before, label);
}

/* ---------- create and remove ---------- */

/** Records items that were just created: undo moves them to the trash, redo brings them back. */
export function recordCreated(ids, label) {
  let trash = null;
  record({
    label,
    undo: async () => (trash = await api('DELETE', '/api/items', { ids })),
    redo: () => api('POST', '/api/restore', trash),
  });
}

export async function remove(ids) {
  const locked = ids.filter((id) => isLocked(item(id)));
  if (locked.length) toast(locked.length === ids.length ? 'Locked items cannot be deleted. Unlock them first: ⇧⌘L' : `${locked.length} locked kept`);
  ids = ids.filter((id) => !locked.includes(id));
  if (!ids.length) return;
  let trash = await attempt(() => api('DELETE', '/api/items', { ids }));
  if (!trash) return;
  select([]);
  await load().catch(() => {});
  record({
    label: ids.length === 1 ? 'delete' : `delete of ${ids.length} items`,
    undo: () => api('POST', '/api/restore', trash),
    redo: async () => (trash = await api('DELETE', '/api/items', { ids })),
  });
  toast(ids.length === 1 ? 'Deleted. ⌘Z brings it back' : `${ids.length} items deleted. ⌘Z brings them back`);
}

/** Copies items into a page, each at its box. Returns the new ids. */
async function copyInto(pageSlug, list) {
  const r = await attempt(() => api('POST', '/api/items', { kind: 'copy', page: pageSlug, items: list }));
  if (!r) return [];
  await load().catch(() => {});
  select(r.ids);
  recordCreated(r.ids, r.ids.length === 1 ? 'duplicate' : `copy of ${r.ids.length} items`);
  return r.ids;
}

/** ⌘D: copies of the selection, to the right of it. */
export function duplicate(ids = S.sel) {
  const list = ids.map(item).filter(Boolean);
  const b = bounds(list);
  if (!b) return;
  return copyInto(S.page, list.map((it) => ({ id: it.id, box: { ...boxOf(it), x: it.x + b.w + 80 } })));
}

/** Copies at given boxes, as an Option-drag leaves them. */
export const copyAt = (list) => copyInto(S.page, list);

/* ---------- the item clipboard ---------- */

let clip = null; // {text, items: [{id, box}]}

/** ⌘C on the canvas: the paths go to the clipboard as text, and the items wait for ⌘V. */
export async function copyItems(ids = S.sel) {
  const list = ids.map(item).filter(Boolean);
  if (!list.length) return false;
  const text = list.map((it) => `taste/pages/${it.id}`).join('\n');
  clip = { text, items: list.map((it) => ({ id: it.id, box: boxOf(it) })) };
  await navigator.clipboard?.writeText(text).catch(() => {});
  toast(list.length === 1 ? 'Copied' : `${list.length} items copied`);
  return true;
}

/** ⌘V: pastes copied items when the clipboard still holds what ⌘C put there. */
export function pasteItems(text) {
  if (!clip || text.trim() !== clip.text) return false;
  const b = bounds(clip.items.map((c) => c.box));
  const sameView = clip.items.every((c) => item(c.id)?.page === S.page);
  // On the same page a paste lands beside the originals; elsewhere it lands in the middle of the view.
  const c = center();
  const dx = sameView ? b.w + 80 : Math.round(c.x - b.x - b.w / 2);
  const dy = sameView ? 0 : Math.round(c.y - b.y - b.h / 2);
  copyInto(S.page, clip.items.map((it) => ({ id: it.id, box: { ...it.box, x: it.box.x + dx, y: it.box.y + dy } })));
  return true;
}

/* ---------- arrange ---------- */

/** Aligns the selection: left, hcenter, right, top, vcenter, bottom. */
export function align(edge) {
  const list = S.sel.map(item).filter((it) => it && !isLocked(it));
  if (list.length < 2) return;
  const b = bounds(list);
  const next = list.map((it) => {
    if (edge === 'left') return { x: b.x };
    if (edge === 'right') return { x: b.x + b.w - it.w };
    if (edge === 'hcenter') return { x: Math.round(b.x + b.w / 2 - it.w / 2) };
    if (edge === 'top') return { y: b.y };
    if (edge === 'bottom') return { y: b.y + b.h - it.h };
    return { y: Math.round(b.y + b.h / 2 - it.h / 2) };
  });
  setBoxes(list, next, 'align');
}

/** Spaces the selection evenly along an axis, keeping the first and last where they are. */
export function distribute(axis) {
  const x = axis === 'x';
  const list = S.sel
    .map(item)
    .filter((it) => it && !isLocked(it))
    .sort((a, b) => (x ? a.x - b.x : a.y - b.y));
  if (list.length < 3) return;
  const size = (it) => (x ? it.w : it.h);
  const start = x ? list[0].x : list[0].y;
  const end = x ? list.at(-1).x + list.at(-1).w : list.at(-1).y + list.at(-1).h;
  const gap = (end - start - list.reduce((s, it) => s + size(it), 0)) / (list.length - 1);
  let at = start;
  const next = list.map((it) => {
    const p = Math.round(at);
    at += size(it) + gap;
    return x ? { x: p } : { y: p };
  });
  setBoxes(list, next, 'distribute');
}

/** Brings the selection to the front or sends it to the back. */
export function arrange(to) {
  const list = S.sel.map(item).filter(Boolean);
  if (!list.length) return;
  const zs = items().map((it) => it.z || 0);
  const z = to === 'front' ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
  setBoxes(list, list.map(() => ({ z })), to === 'front' ? 'bring to front' : 'send to back');
}

/* ---------- names, notes, new screens ---------- */

export async function renameTo(it, title) {
  let id = it.id;
  const old = it.title;
  const r = await attempt(() => api('PATCH', '/api/items', { id, title }));
  if (!r) return null;
  id = r.id;
  record({
    label: 'rename',
    undo: async () => (id = (await api('PATCH', '/api/items', { id, title: old })).id),
    redo: async () => (id = (await api('PATCH', '/api/items', { id, title })).id),
  });
  return r.id;
}

export async function setNoteText(it, text) {
  const old = it.text;
  it.text = text;
  if (!(await attempt(() => api('PUT', '/api/note', { id: it.id, text })))) return;
  record({ label: 'note edit', undo: () => api('PUT', '/api/note', { id: it.id, text: old }), redo: () => api('PUT', '/api/note', { id: it.id, text }) });
}

/** A new, empty draft screen at a box, made with the frame tool. */
export async function newScreen(box) {
  const w = Math.max(240, Math.round(box.w || S.project.viewport.width));
  const hgt = Math.max(120, Math.round(box.h || S.project.viewport.height));
  const r = await attempt(() => api('POST', '/api/items', { kind: 'draft', page: S.page, title: 'Untitled', box: { x: Math.round(box.x), y: Math.round(box.y), w, h: hgt }, height: hgt }));
  if (!r) return null;
  await load().catch(() => {});
  select([r.id]);
  recordCreated([r.id], 'new screen');
  return r.id;
}

/** Pasted HTML becomes a draft screen in the middle of the view. */
export async function pasteHtml(html) {
  const c = center();
  const w = S.project.viewport.width;
  const r = await attempt(() => api('POST', '/api/items', { kind: 'draft', page: S.page, title: 'Pasted', html, box: { x: Math.round(c.x - w / 2), y: Math.round(c.y - 300), w, h: 600 } }));
  if (!r) return;
  await load().catch(() => {});
  select([r.id]);
  recordCreated([r.id], 'paste');
  toast('Pasted as a draft screen');
}

/** A pasted URL of the running app (or any site) becomes a live screen. */
export async function pasteUrl(url) {
  const u = new URL(url);
  const src = Object.entries(S.sources).find(([, s]) => s.url && new URL(s.url).origin === u.origin);
  const c = center();
  const w = S.project.viewport.width;
  const body = src ? { source: src[0], route: u.pathname + u.search } : { url: u.href };
  const r = await attempt(() => api('POST', '/api/items', { kind: 'live', page: S.page, ...body, box: { x: Math.round(c.x - w / 2), y: Math.round(c.y - 300), w, h: S.project.viewport.height } }));
  if (!r) return;
  await load().catch(() => {});
  select([r.id]);
  recordCreated([r.id], 'live screen');
  toast(src ? `Live screen of ${src[0]}${u.pathname}` : `Live screen of ${u.host}`);
}

