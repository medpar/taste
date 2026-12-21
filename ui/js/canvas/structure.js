import { toast } from '../dom.js';
import { S, item, select, setPanel } from '../store.js';
import { copyHtml, pickAfterReload, pickAllAfterReload, setElement, write } from './edit.js';
import * as frames from './frames.js';

/**
 * Working with the element tree of a draft screen, the way a design tool
 * does: step to a sibling, a child or the parent; delete, duplicate and
 * reorder; insert a rectangle or a line of text. Each change is written to
 * the screen file and can be undone like any other.
 */

const isDraft = (it) => it && (it.kind === 'html' || it.kind === 'jsx');
const picked = () => {
  const el = S.element;
  const it = el && item(el.item);
  return it ? { el, it } : null;
};

/** Tab, Shift+Tab, Enter and Shift+Enter: the next or previous sibling, the first child, the parent. */
export async function navigate(rel) {
  const p = picked();
  if (!p) return false;
  if (rel === 'parent' && p.el.node?.root) return select([p.it.id]), true;
  const r = await frames.pickNode(p.it.id, { i: p.el.i, rel });
  if (r) setElement(p.it.id, r);
  else if (rel === 'child') toast('This element has nothing inside it');
  return true;
}

function editable(p) {
  if (!p) return false;
  if (!isDraft(p.it)) return toast('Fork this live screen to change it here.'), false;
  if (p.el.node?.src?.at == null) return toast('This element is not written in the screen file.'), false;
  return true;
}

/** Where each picked element is written, for a change to all of them. */
const sources = () => S.elements.map((e) => ({ at: e.node?.src?.at, tag: e.anchor.tag })).filter((f) => f.at != null);

/** Delete: removes the picked element and picks its neighbour; with several picked, removes them all. */
export async function removePicked() {
  const p = picked();
  if (!editable(p)) return false;
  if (S.elements.length > 1) {
    const from = sources();
    if (await write(p.it, p.el.node, { op: 'remove', from }, `delete of ${from.length} elements`)) select([p.it.id]);
    return true;
  }
  if (p.el.node.root && !p.el.node.prev && !p.el.node.next) return toast('This is the whole screen. Select the screen to delete it.'), true;
  const r = await write(p.it, p.el.node, { op: 'remove' }, 'delete element');
  if (r) {
    const near = p.el.node.prev || p.el.node.next;
    // A previous sibling keeps its offset; the next one moves up by what was removed, so pick the parent instead.
    if (p.el.node.prev) pickAfterReload(p.it.id, near.at);
    else select([p.it.id]);
  }
  return true;
}

/** ⌘D on a picked element: a copy right after it, picked. */
export async function duplicatePicked() {
  const p = picked();
  if (!editable(p)) return false;
  if (S.elements.length > 1) {
    const from = sources();
    const r = await write(p.it, p.el.node, { op: 'duplicate', from }, `duplicate of ${from.length} elements`);
    if (r) pickAllAfterReload(p.it.id, r.ats);
    return true;
  }
  const r = await write(p.it, p.el.node, { op: 'duplicate' }, 'duplicate element');
  if (r) pickAfterReload(p.it.id, r.at);
  return true;
}

/** ⌥↑ and ⌥↓: moves the element before its previous sibling or after its next one. */
export async function movePicked(dir) {
  const p = picked();
  if (!editable(p)) return false;
  const other = dir < 0 ? p.el.node.prev : p.el.node.next;
  if (!other) return toast(dir < 0 ? 'Already first' : 'Already last'), true;
  const r = await write(p.it, p.el.node, { op: 'swap', with: other }, dir < 0 ? 'move up' : 'move down');
  if (r) pickAfterReload(p.it.id, r.at);
  return true;
}

/** Pastes markup into the picked element of a draft, after it. */
export async function insertAfterPicked(html) {
  const p = picked();
  if (!editable(p)) return false;
  const r = await write(p.it, p.el.node, { op: 'insert', html, where: 'after' }, 'paste');
  if (r) pickAfterReload(p.it.id, r.at);
  return true;
}

/** ⌘X on picked elements: their markup goes to the clipboard, and they leave the screen. */
export async function cutPicked() {
  const p = picked();
  if (!editable(p)) return false;
  if (await copyHtml({ quiet: true })) await removePicked();
  return true;
}

/** What is on the clipboard takes the place of the picked element. */
export async function pasteToReplace() {
  const p = picked();
  if (!editable(p)) return false;
  const html = (await navigator.clipboard.readText().catch(() => '')).trim();
  if (!/^<[a-z][\s\S]*>$/i.test(html)) return toast('Copy an element first: its markup replaces this one.'), true;
  const r = await write(p.it, p.el.node, { op: 'replace', html }, 'paste to replace');
  if (r) pickAfterReload(p.it.id, r.at ?? p.el.node.src.at);
  return true;
}

/**
 * Puts new markup at a point of a draft: inside the element under the point,
 * or after it when that element holds text or cannot hold children.
 */
export async function insertAtPoint(it, x, y, html, { label, edit = false } = {}) {
  if (!isDraft(it)) return toast('Draw inside a draft screen. Live screens show the running app.'), false;
  const r = await frames.hit(it.id, x, y);
  const node = r?.node;
  if (!node?.src || node.src.at == null) return toast('Nothing written in the screen file is under that point.'), false;
  S.element = { item: it.id, i: r.i, anchor: r.anchor, rect: r.rect, node };
  const done = await write(it, node, { op: 'insert', html, where: node.leaf ? 'after' : 'inside', tag: r.anchor.tag }, label);
  if (!done) return false;
  pickAfterReload(it.id, done.at, edit);
  setPanel('inspect');
  return true;
}
