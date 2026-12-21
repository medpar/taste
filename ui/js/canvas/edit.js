import { api } from '../api.js';
import { attempt, copy, toast } from '../dom.js';
import { record } from '../history.js';
import { S, emit, isLocked, item, on, select, setPanel } from '../store.js';
import { toWorld } from './camera.js';
import * as frames from './frames.js';

/**
 * The element picked inside a screen: choosing it, and editing its text,
 * inline styles and classes. Every edit is written into the screen file at
 * the element's own tag and can be undone.
 */

const isDraft = (it) => it && (it.kind === 'html' || it.kind === 'jsx');

/** Recent edits made here, so the canvas does not flash them as an agent's change. */
export const localEdits = new Map(); // item id -> time

/** What the canvas keeps of an element the frame described. */
export const asElement = (id, r) => ({ item: id, i: r.i, anchor: r.anchor, rect: r.rect, styles: r.styles, node: r.node });

export function setElement(id, r) {
  if (!r) return select([id]);
  select([id], { element: asElement(id, r) });
}

/** Picks several elements of one screen; the last is the one the panel shows. */
export function setElements(id, list) {
  if (!list.length) return select([id]);
  select([id], { elements: list });
}

/** The tag name of a picked element, by its node. */
const tagOf = (node) => (S.elements.find((e) => e.node === node) || S.element)?.anchor?.tag;

export const LOCKED = 'This screen is locked. Unlock it to change it: ⇧⌘L, or the lock on its row.';

/** Picks an element by its number in the frame, as the layers list does. */
export async function pickLayer(id, i) {
  const r = await frames.pickNode(id, { i });
  setElement(id, r);
  if (r) setPanel('inspect');
}

/** Escape: from an element to its parent, and from the outermost element to the screen. */
export async function pickParent() {
  const el = S.element;
  if (!el) return false;
  if (el.node?.root) {
    select([el.item]);
    return true;
  }
  const r = await frames.pickNode(el.item, { i: el.i, parent: true });
  setElement(el.item, r);
  return true;
}

let next = null; // {item, at | ats, edit}: what to pick once the screen reloads after a structural edit

/** After a structural edit, picks the element that starts at `at` in the new file (and maybe starts typing in it). */
export function pickAfterReload(id, at, edit = false) {
  next = at == null ? null : { item: id, at, edit };
}

/** The same for several elements, by where each starts. */
export function pickAllAfterReload(id, ats) {
  next = ats?.length ? { item: id, at: ats[0], ats } : null;
}

/** Picks a node in a screen that has just loaded. A JSX screen says it is ready before it has drawn, so this tries a few times. */
async function pickSoon(id, q, still = () => true) {
  let r = null;
  for (let n = 0; n < 6 && !r && still(); n++) {
    if (n) await new Promise((ok) => setTimeout(ok, 120));
    r = await frames.pickNode(id, q);
  }
  return r;
}

/** After a screen reloads, finds the picked element again in the new document. */
export async function refreshElement(id) {
  if (next?.item === id) {
    const want = next;
    next = null;
    const r = await pickSoon(id, { at: want.at });
    if (!r) return;
    if (want.ats?.length > 1) {
      const all = ((await frames.many(id, want.ats.map((at) => ({ at }))))?.many || []).filter(Boolean);
      return setElements(id, all.map((d) => asElement(id, d)));
    }
    setElement(id, r);
    setPanel('inspect');
    if (want.edit && r.node?.text != null) startTextEdit(item(id), r.i);
    return;
  }
  const el = S.element;
  if (!el || el.item !== id) return;
  const list = S.elements;
  const found = await Promise.all(list.map((e) => pickSoon(id, { anchor: e.anchor }, () => S.element === el)));
  if (S.element !== el) return;
  found.forEach((r, k) => r && Object.assign(list[k], { i: r.i, anchor: r.anchor, rect: r.rect, styles: r.styles, node: r.node }));
  emit('element');
}

/** Writes one edit to the element's tag and records how to undo it. */
export async function write(it, node, edit, label) {
  if (isLocked(it)) return toast(LOCKED, { error: true }), null;
  if (!node?.src || node.src.at == null) return toast('This element is not written in the screen file, so it cannot be edited here.', { error: true }), null;
  localEdits.set(it.id, Date.now());
  const r = await attempt(() => api('POST', '/api/edit', { id: it.id, at: node.src.at, version: node.version, ...edit, tag: edit.tag || tagOf(node) }));
  if (!r) return emit('frames', [it.id]), null;
  let back = { content: r.previous, expect: r.version };
  record({
    label,
    undo: async () => {
      localEdits.set(it.id, Date.now());
      const u = await api('PUT', '/api/file', { id: it.id, ...back });
      back = { content: u.previous, expect: u.version };
    },
    redo: async () => {
      localEdits.set(it.id, Date.now());
      const u = await api('PUT', '/api/file', { id: it.id, ...back });
      back = { content: u.previous, expect: u.version };
    },
  });
  // The panel reads the element again, so it shows what was written; the next edit then builds on this version.
  refreshElement(it.id).then(() => {
    const n = S.element?.item === it.id ? S.element.node : null;
    if (n?.src?.at === node.src.at && r.version) n.version = r.version;
  });
  return r;
}

/**
 * One change to several elements of a screen, written at once and undone at
 * once: `[{node, edit}]`, where each edit holds styles or attributes.
 */
export async function writeMany(it, list, label) {
  if (isLocked(it)) return toast(LOCKED, { error: true }), null;
  const ok = list.filter((x) => x.node?.src?.at != null);
  if (!ok.length) return toast('These elements are not written in the screen file, so they cannot be edited here.', { error: true }), null;
  if (ok.length === 1) return write(it, ok[0].node, ok[0].edit, label);
  localEdits.set(it.id, Date.now());
  const edits = ok.map(({ node, edit }) => ({ at: node.src.at, tag: S.elements.find((e) => e.node === node)?.anchor?.tag || edit.tag, ...edit }));
  const r = await attempt(() => api('POST', '/api/edit', { op: 'batch', id: it.id, version: ok[0].node.version, edits }));
  if (!r) return emit('frames', [it.id]), null;
  let back = { content: r.previous, expect: r.version };
  const swap = async () => {
    localEdits.set(it.id, Date.now());
    const u = await api('PUT', '/api/file', { id: it.id, ...back });
    back = { content: u.previous, expect: u.version };
  };
  record({ label, undo: swap, redo: swap });
  refreshElement(it.id);
  return r;
}

/** Double-click on text in a draft: retype it in place. Resolves false when there is no text there. */
export async function editText(it, e) {
  if (!isDraft(it)) return false;
  const p = toWorld(e.clientX, e.clientY);
  const r = await frames.hit(it.id, p.x - it.x, p.y - it.y, true);
  if (!r?.node || r.node.text == null || r.node.src?.at == null) return false;
  setElement(it.id, r);
  startTextEdit(it, r.i);
  return true;
}

/** Enter on a picked text element, or the Edit text command. */
export function editPickedText() {
  const el = S.element;
  const it = el && item(el.item);
  if (!isDraft(it) || el.node?.text == null) return false;
  startTextEdit(it, el.i);
  return true;
}

export function startTextEdit(it, i) {
  S.editing = it.id;
  emit('editing');
  frames.focus(it.id);
  frames.send(it.id, { t: 'edit', i });
}

// A screen that reloads while its text is being typed loses that edit; the canvas stops waiting for it.
on('frames', (which) => {
  if (S.editing && (which === 'all' || which?.includes?.(S.editing))) {
    S.editing = null;
    emit('editing');
  }
});

on('frame-edited', async (m) => {
  S.editing = null;
  emit('editing');
  const it = item(m.id);
  if (!it || m.text == null) return;
  await write(it, { src: m.src, version: m.version }, { text: m.text, tag: S.element?.anchor?.tag }, 'text edit');
});

let styleTimer = 0;
let pending = { style: {}, attrs: {} };

/** Shows a style on the element at once and writes it to the file a moment later, as one change. */
export function setStyle(prop, value) {
  change({ style: { [prop]: value } });
}

/** Sets several style properties at once in a single frame IPC and one file write. */
export function setStyles(style) {
  change({ style });
}

/** Sets data attributes on the picked elements (a shader's settings), shown at once and written as setStyle writes. */
export function setAttrs(attrs) {
  change({ attrs });
}

/** Shows a change in the screen at once, and writes the changes of a quarter second together. */
function change({ style, attrs }) {
  const el = S.element;
  const it = el && item(el.item);
  if (!isDraft(it)) return;
  if (isLocked(it)) return toast(LOCKED, { error: true });
  // With several elements picked, a change goes to all of them.
  const all = S.elements.length > 1 ? S.elements : [el];
  for (const e of all) {
    if (style) frames.send(it.id, { t: 'style', i: e.i, style });
    if (attrs) frames.send(it.id, { t: 'attrs', i: e.i, attrs });
  }
  for (const [k, v] of Object.entries(style || {})) pending.style[k] = v || null;
  Object.assign(pending.attrs, attrs || {});
  const nodes = all.map((e) => e.node);
  const flush = () => {
    // Wait until an active scrub/slider drag finishes before writing to disk & reloading the frame.
    if (S.holding) {
      styleTimer = setTimeout(flush, 120);
      return;
    }
    const edit = {};
    if (Object.keys(pending.style).length) edit.style = pending.style;
    if (Object.keys(pending.attrs).length) edit.attrs = pending.attrs;
    pending = { style: {}, attrs: {} };
    if (!edit.style && !edit.attrs) return;
    const label = edit.attrs ? 'shader change' : 'style change';
    if (nodes.length > 1) writeMany(it, nodes.map((node) => ({ node, edit })), label);
    else write(it, nodes[0], edit, label);
  };
  clearTimeout(styleTimer);
  styleTimer = setTimeout(flush, 250);
}

export function setClasses(value) {
  const el = S.element;
  const it = el && item(el.item);
  if (!isDraft(it)) return;
  write(it, el.node, { classes: value }, 'class change');
}

/** Copies the markup of the picked elements, without the attributes Taste adds. Resolves true once copied. */
export async function copyHtml({ quiet = false } = {}) {
  if (!S.element) return false;
  const html = (await Promise.all(S.elements.map((e) => frames.outer(e.item, e.i)))).map((r) => r?.html).filter((s) => s != null);
  if (!html.length) return false;
  return attempt(async () => {
    await navigator.clipboard.writeText(html.join('\n'));
    if (!quiet) toast(html.length > 1 ? `${html.length} elements copied` : 'Copied as HTML');
    return true;
  });
}

/** Copies the picked elements as JSX, for a React codebase: attribute names, style objects, closed tags. */
export async function copyJsx() {
  const nodes = S.elements.map((e) => ({ at: e.node?.src?.at, tag: e.anchor.tag })).filter((n) => n.at != null);
  if (!nodes.length) return toast('This element is not written in the screen file.', { error: true });
  const r = await attempt(() => api('POST', '/api/code', { id: S.element.item, nodes, format: 'jsx' }));
  if (r) copy(r.code, 'Copied as JSX');
}

/** Copies the picked element's computed styles as CSS declarations. */
export function copyCss() {
  const st = S.element?.styles;
  if (!st) return;
  copy(Object.entries(st).map(([k, v]) => `${k}: ${v};`).join('\n'), 'CSS copied');
}

/** Copies where the element is written: the file and line, for a chat with an agent. */
export function copyLocation() {
  const el = S.element;
  if (!el) return;
  copy(`taste/pages/${el.item}${el.anchor.line ? ':' + el.anchor.line : ''}`, 'Location copied');
}

