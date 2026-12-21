import { api, load } from '../api.js';
import { attempt, copy, toast } from '../dom.js';
import { record } from '../history.js';
import { S, isFrame, isLocked, item, items, page } from '../store.js';
import { asElement, pickAfterReload, setElements, write, writeMany } from './edit.js';
import * as frames from './frames.js';
import { around } from './items.js';
import { movePicked } from './structure.js';
import { markOne } from './stage.js';

/**
 * Commands on the picked elements of a screen, as Paper has them: align and
 * distribute, lock and hide, group and ungroup, copy and paste styles,
 * opacity from the number keys, the order among siblings and arrow nudges.
 */

const picked = () => {
  const it = S.element && item(S.element.item);
  return it ? { it, list: S.elements.length ? S.elements : [S.element] } : null;
};
const px = (v) => parseFloat(v) || 0;
const parentBox = (e, it) => (e.node?.prect?.[2] ? e.node.prect : [0, 0, it.w, it.h]);

/** Where an element goes when aligned: `edge` of `box`, for left, hcenter, right, top, vcenter or bottom. */
function target(dir, r, box) {
  if (dir === 'left') return { x: box[0] };
  if (dir === 'right') return { x: box[0] + box[2] - r[2] };
  if (dir === 'hcenter') return { x: box[0] + (box[2] - r[2]) / 2 };
  if (dir === 'top') return { y: box[1] };
  if (dir === 'bottom') return { y: box[1] + box[3] - r[3] };
  return { y: box[1] + (box[3] - r[3]) / 2 };
}

const ACROSS = { left: 'flex-start', hcenter: 'center', right: 'flex-end', top: 'flex-start', vcenter: 'center', bottom: 'flex-end' };
const horizontal = (dir) => dir === 'left' || dir === 'hcenter' || dir === 'right';

/**
 * ⌥A ⌥H ⌥D ⌥W ⌥V ⌥S. One element aligns in its parent; several align to the
 * box around them. An absolute element moves; a flex child takes align-self
 * across the flow; a block takes auto margins to sit left, centre or right.
 */
export function alignElements(dir) {
  const p = picked();
  if (!p) return false;
  const { it, list } = p;
  const box = list.length > 1 ? around(list.map((e) => e.rect)) : parentBox(list[0], it);
  const edits = [];
  let skipped = 0;
  for (const e of list) {
    const r = e.rect;
    const flex = e.node?.pflex;
    if (e.node?.abs) {
      const t = target(dir, r, box);
      const style = {};
      if (t.x != null) style.left = `${Math.round(px(e.styles?.left) + t.x - r[0])}px`;
      if (t.y != null) style.top = `${Math.round(px(e.styles?.top) + t.y - r[1])}px`;
      edits.push({ node: e.node, edit: { style } });
    } else if (list.length === 1 && flex && (flex === 'row') !== horizontal(dir)) {
      edits.push({ node: e.node, edit: { style: { 'align-self': ACROSS[dir] === 'flex-start' ? null : ACROSS[dir] } } });
    } else if (list.length === 1 && !flex && horizontal(dir)) {
      const m = { left: ['0px', 'auto'], hcenter: ['auto', 'auto'], right: ['auto', '0px'] }[dir];
      edits.push({ node: e.node, edit: { style: { 'margin-left': m[0], 'margin-right': m[1] } } });
    } else skipped++;
  }
  if (!edits.length) {
    toast(list.length === 1 ? 'It follows its parent’s layout that way. Turn on Absolute position (⌥P) to place it freely, or set the parent’s alignment under Flex.' : 'Only absolute elements line up with each other. Turn on Absolute position (⌥P) first.');
    return true;
  }
  if (skipped) toast(`${skipped} in the flow kept their place`);
  writeMany(it, edits, 'align');
  return true;
}

/** ⌃⌥H ⌃⌥V: even gaps between three or more absolute elements, the outermost two staying put. */
export function distributeElements(axis) {
  const p = picked();
  if (!p) return false;
  const list = p.list.filter((e) => e.node?.abs);
  if (list.length < 3) return toast('Distributing needs three absolute elements or more.'), true;
  const [o, s] = axis === 'x' ? [0, 2] : [1, 3];
  const sorted = [...list].sort((a, b) => a.rect[o] - b.rect[o]);
  const first = sorted[0].rect;
  const last = sorted[sorted.length - 1].rect;
  const used = sorted.reduce((n, e) => n + e.rect[s], 0);
  const gap = (last[o] + last[s] - first[o] - used) / (sorted.length - 1);
  let at = first[o];
  const edits = sorted.map((e) => {
    const prop = axis === 'x' ? 'left' : 'top';
    const style = { [prop]: `${Math.round(px(e.styles?.[prop]) + at - e.rect[o])}px` };
    at += e.rect[s] + gap;
    return { node: e.node, edit: { style } };
  });
  writeMany(p.it, edits, 'distribute');
  return true;
}

/** ⇧⌘L: locks or unlocks the picked elements, or the selected screens. */
export async function toggleLock() {
  const p = picked();
  if (p) {
    const lock = !p.list.every((e) => e.node?.lockedSelf);
    const done = await writeMany(p.it, p.list.map((e) => ({ node: e.node, edit: { attrs: { 'data-locked': lock ? 'true' : null } } })), lock ? 'lock' : 'unlock');
    if (done) toast(lock ? 'Locked: clicks on the canvas pass over it. Pick it in Layers to change it.' : 'Unlocked');
    return true;
  }
  const list = S.sel.map(item).filter(Boolean);
  if (!list.length) return false;
  const lock = !list.every((it) => it.locked);
  await lockItems(list, lock);
  return true;
}

/** Locks or unlocks screens, notes and images on the canvas: they stay where they are and cannot change there. */
export async function lockItems(list, lock) {
  const slug = list[0].page;
  const patch = (on) => Object.fromEntries(list.map((it) => [it.file, { locked: on }]));
  const was = Object.fromEntries(list.map((it) => [it.file, { locked: !!it.locked }]));
  if (!(await attempt(() => api('PUT', '/api/layout', { page: slug, patch: patch(lock) })))) return;
  record({ label: lock ? 'lock' : 'unlock', undo: () => api('PUT', '/api/layout', { page: slug, patch: was }), redo: () => api('PUT', '/api/layout', { page: slug, patch: patch(lock) }) });
  await load().catch(() => {});
  toast(lock ? (list.length === 1 ? 'Locked. It cannot be moved, resized, deleted or edited on the canvas' : `${list.length} items locked`) : 'Unlocked');
}

/** Locks or unlocks a whole page: nothing on it moves or changes on the canvas. */
export async function lockPage(p, lock) {
  if (!(await attempt(() => api('PATCH', '/api/pages', { page: p.slug, locked: lock })))) return;
  record({ label: lock ? 'page lock' : 'page unlock', undo: () => api('PATCH', '/api/pages', { page: p.slug, locked: !lock }), redo: () => api('PATCH', '/api/pages', { page: p.slug, locked: lock }) });
  await load().catch(() => {});
  toast(lock ? `Page “${p.title}” locked` : `Page “${p.title}” unlocked`);
}

/** ⇧⌥⌘L: unlocks the page, everything on it, and the locked elements of the screen in hand. */
export async function unlockAll() {
  const pg = page();
  if (!pg) return;
  if (pg.locked) await lockPage(pg, false);
  const list = items().filter((it) => it.locked);
  if (list.length) await lockItems(list, false);
  const it = (S.element && item(S.element.item)) || (S.sel.length === 1 && isFrame(item(S.sel[0])) ? item(S.sel[0]) : null);
  if (!it || !frames.isReady(it.id)) return;
  const t = await frames.tree(it.id);
  const ids = (t?.nodes || []).filter((n) => n.l).map((n) => ({ i: n.i }));
  if (!ids.length) return;
  const found = ((await frames.many(it.id, ids))?.many || []).filter(Boolean);
  await writeMany(it, found.map((d) => ({ node: d.node, edit: { attrs: { 'data-locked': null } } })), 'unlock all');
}

/** ⇧⌘H: hides the picked elements, or shows them again. */
export function toggleHidden() {
  const p = picked();
  if (!p) return false;
  const hide = !p.list.every((e) => e.node?.hidden);
  writeMany(p.it, p.list.map((e) => ({ node: e.node, edit: { style: { visibility: hide ? 'hidden' : null } } })), hide ? 'hide' : 'show');
  return true;
}

/** ⌥⌘G: wraps the picked elements in a frame; ⇧A wraps them in a flex frame, or gives one element flex. */
export async function group({ flex = false } = {}) {
  const p = picked();
  if (!p) return false;
  const { it, list } = p;
  if (flex && list.length === 1 && list[0].node?.kids) {
    await write(it, list[0].node, { style: { display: 'flex', 'flex-direction': list[0].node.pflex === 'row' ? 'row' : 'column', gap: '8px' } }, 'add flex');
    return true;
  }
  const dir = list.length > 1 && around(list.map((e) => e.rect))[2] > around(list.map((e) => e.rect))[3] * 1.5 ? 'row' : 'column';
  const flexCss = flex ? `display: flex; flex-direction: ${dir}; gap: 8px` : '';
  let open = flex ? `<div data-layer="Frame" style="${flexCss}">` : '<div data-layer="Frame">';
  let from = list.map((e) => ({ at: e.node?.src?.at, tag: e.anchor.tag }));
  // Absolute elements go in a frame placed where they are, and keep their spot inside it (in a flex frame, they join its flow).
  if (list.every((e) => e.node?.abs)) {
    const css = (e, k) => px(e.styles?.[k]);
    const L = Math.min(...list.map((e) => css(e, 'left')));
    const T = Math.min(...list.map((e) => css(e, 'top')));
    const W = Math.max(...list.map((e) => css(e, 'left') + e.rect[2])) - L;
    const H = Math.max(...list.map((e) => css(e, 'top') + e.rect[3])) - T;
    open = `<div data-layer="Frame" style="position: absolute; left: ${Math.round(L)}px; top: ${Math.round(T)}px${flex ? `; ${flexCss}` : `; width: ${Math.round(W)}px; height: ${Math.round(H)}px`}">`;
    from = list.map((e, k) => ({ ...from[k], style: flex ? { position: null, left: null, top: null } : { left: `${Math.round(css(e, 'left') - L)}px`, top: `${Math.round(css(e, 'top') - T)}px` } }));
  }
  if (from.some((f) => f.at == null)) return toast('These elements are not written in the screen file.'), true;
  const r = await write(it, list[0].node, { op: 'wrap', from, html: open }, flex ? 'wrap in flex' : 'group');
  if (r?.at != null) pickAfterReload(it.id, r.at);
  return true;
}

/** ⇧⌘G: puts the picked element's children in its place. */
export async function ungroup() {
  const p = picked();
  if (!p || p.list.length !== 1) return false;
  const r = await write(p.it, p.list[0].node, { op: 'unwrap' }, 'ungroup');
  if (r?.at != null) pickAfterReload(p.it.id, r.at);
  return true;
}

/** ⌥⇧A: the picked element stops being a flex container. */
export function removeFlex() {
  const p = picked();
  if (!p) return false;
  writeMany(p.it, p.list.map((e) => ({ node: e.node, edit: { style: { display: null, 'flex-direction': null, gap: null, 'flex-wrap': null, 'justify-content': null, 'align-items': null } } })), 'remove flex');
  return true;
}

let clip = null; // the styles copied with ⌥⌘C

/** ⌥⌘C: copies the picked element's own styles, to paste on others. */
export function copyStyles() {
  const el = S.element;
  if (!el) return false;
  clip = el.node?.inline || '';
  if (!clip) return toast('This element has no styles of its own to copy.'), true;
  copy(clip, 'Styles copied. ⌥⌘V pastes them on other elements');
  return true;
}

/** ⌥⌘V: pastes the copied styles on every picked element. */
export function pasteStyles() {
  const p = picked();
  if (!p || clip == null) return false;
  const style = {};
  for (const part of clip.split(/;(?![^(]*\))/)) {
    const i = part.indexOf(':');
    if (i > 0) style[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  writeMany(p.it, p.list.map((e) => ({ node: e.node, edit: { style } })), 'paste styles');
  return true;
}

/** 1 to 9 and 0: the picked elements' opacity, 10% to 90% and 100%, as in Paper and Figma. */
export function setOpacity(digit) {
  const p = picked();
  if (!p) return false;
  const v = digit === 0 ? null : String(digit / 10);
  for (const e of p.list) frames.send(p.it.id, { t: 'style', i: e.i, style: { opacity: v } });
  writeMany(p.it, p.list.map((e) => ({ node: e.node, edit: { style: { opacity: v } } })), 'opacity');
  return true;
}

/** ⌘A with an element picked: it and its siblings, except the locked ones. */
export async function selectSiblings() {
  const el = S.element;
  const it = el && item(el.item);
  if (!it) return false;
  const t = await frames.tree(it.id);
  if (!t) return true;
  const me = t.nodes.find((n) => n.i === el.i);
  const at = t.nodes.indexOf(me);
  let start = at;
  while (start > 0 && t.nodes[start - 1].d >= me.d) start--;
  const sibs = [];
  for (let k = start; k < t.nodes.length && t.nodes[k].d >= me.d; k++) if (t.nodes[k].d === me.d && !t.nodes[k].l) sibs.push({ i: t.nodes[k].i });
  const found = ((await frames.many(it.id, sibs))?.many || []).filter(Boolean);
  if (found.length) setElements(it.id, found.map((d) => asElement(it.id, d)));
  return true;
}

/** ⌥⌘A: every element of the screen built like the picked one, such as each row of a table. */
export async function selectMatching() {
  const el = S.element;
  if (!el) return false;
  const found = ((await frames.matching(el.item, el.i))?.many || []).filter(Boolean);
  if (found.length < 2) return toast('Nothing else here is built like this one.'), true;
  setElements(el.item, found.map((d) => asElement(el.item, d)));
  toast(`${found.length} alike`);
  return true;
}

/** ] and [ bring the picked element to the end of its siblings or send it to the start; ⌘] ⌘[ move it one step. */
export async function order(where) {
  const p = picked();
  if (!p || p.list.length !== 1) return false;
  const e = p.list[0];
  if (where === 'forward' || where === 'backward') return movePicked(where === 'forward' ? 1 : -1);
  const to = where === 'front' ? e.node?.last : e.node?.first;
  if (!to || to.at === e.node?.src?.at) return toast(where === 'front' ? 'Already at the front' : 'Already at the back'), true;
  const r = await write(p.it, e.node, { op: 'move', from: [{ at: e.node.src.at, tag: e.anchor.tag }], to, where: where === 'front' ? 'after' : 'before' }, where === 'front' ? 'bring to front' : 'send to back');
  if (r?.at != null) pickAfterReload(p.it.id, r.at);
  return true;
}

let pending = null; // {it, list, from, t}

/** Arrows: absolute elements move by a pixel (⇧ ten); in a flow they move along it among their siblings. */
export function nudgeElements(dx, dy) {
  const p = picked();
  if (!p) return false;
  const { it, list } = p;
  if (!list.every((e) => e.node?.abs)) {
    if (list.length > 1) return toast('Arrows move absolute elements, or one element among its siblings.'), true;
    const flow = list[0].node?.pflex === 'row' ? 'x' : 'y';
    if ((flow === 'x' && !dx) || (flow === 'y' && !dy)) return true;
    return movePicked((dx || dy) < 0 ? -1 : 1), true;
  }
  if (isLocked(it)) return true;
  if (!pending || pending.it !== it || pending.list !== list) pending = { it, list, from: list.map((e) => ({ left: px(e.styles?.left), top: px(e.styles?.top) })), dx: 0, dy: 0 };
  pending.dx += dx;
  pending.dy += dy;
  const style = (k) => ({ left: `${pending.from[k].left + pending.dx}px`, top: `${pending.from[k].top + pending.dy}px` });
  list.forEach((e, k) => {
    frames.send(it.id, { t: 'style', i: e.i, style: style(k) });
    e.rect = [e.rect[0] + dx, e.rect[1] + dy, e.rect[2], e.rect[3]];
  });
  markOne(it.id);
  clearTimeout(pending.t);
  pending.t = setTimeout(() => {
    const done = pending;
    pending = null;
    writeMany(done.it, done.list.map((e, k) => ({ node: e.node, edit: { style: { left: `${done.from[k].left + done.dx}px`, top: `${done.from[k].top + done.dy}px` } } })), 'nudge');
  }, 400);
  return true;
}
