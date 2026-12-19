import { api } from '../api.js';
import { attempt, menu } from '../dom.js';
import { S, isFrame, item, items, select, setPanel, setTool } from '../store.js';
import { align, arrange, copyItems, distribute, duplicate, newScreen, remove } from './actions.js';
import { toWorld } from './camera.js';
import { copyCss, copyHtml, copyLocation, editPickedText, pickElement, pickParent } from './edit.js';
import { copyPng, exportItems } from './exporting.js';
import { checkLive, forkLive, pasteFromClipboard } from './commands.js';
import { duplicatePicked, movePicked, removePicked } from './structure.js';
import { fitAll, interact, rename } from './view.js';
import { openCompare } from './compare.js';
import { keepVariant, variationsDialog } from './variants.js';

/** The right-click menus: on the canvas, on items, and on an element picked inside a screen. */

const at = (e) => ({ x: e.clientX, y: e.clientY });

export async function openMenu(e) {
  const itemEl = e.target.closest('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  if (!it) return canvasMenu(e);
  // A right-click inside the one selected screen picks the element under it first, as a click would.
  if (isFrame(it) && S.sel.length === 1 && S.sel[0] === it.id && S.tool === 'select') {
    await pickElement(it, e);
    if (S.element?.item === it.id) return elementMenu(e, it);
  } else if (!S.sel.includes(it.id)) select([it.id]);
  itemMenu(e);
}

function canvasMenu(e) {
  const p = toWorld(e.clientX, e.clientY);
  menu(at(e), [
    { label: 'Paste', kbd: '⌘V', run: () => pasteFromClipboard() },
    '-',
    { label: 'New screen here', kbd: 'F', run: () => newScreen({ x: p.x, y: p.y }) },
    { label: 'Add a note', kbd: 'N', run: () => setTool('note') },
    '-',
    { label: 'Select all', kbd: '⌘A', run: () => select(items().map((i) => i.id)), disabled: !items().length },
    { label: 'Fit everything', kbd: '⇧1', run: fitAll, disabled: !items().length },
  ]);
}

function elementMenu(e, it) {
  const draft = it.kind === 'html' || it.kind === 'jsx';
  menu(at(e), [
    { label: 'Comment on this', kbd: 'C', run: () => setPanel('inspect') },
    draft && S.element.node?.text != null && { label: 'Edit text', kbd: '↵', run: editPickedText },
    { label: 'Select parent', kbd: 'Esc', run: pickParent },
    '-',
    draft && { label: 'Duplicate', kbd: '⌘D', run: duplicatePicked },
    draft && { label: 'Move up', kbd: '↑', run: () => movePicked(-1), disabled: !S.element.node?.prev },
    draft && { label: 'Move down', kbd: '↓', run: () => movePicked(1), disabled: !S.element.node?.next },
    draft && '-',
    { label: 'Copy as PNG', kbd: '⇧⌘C', run: () => copyPng(it.id, S.element.anchor.selector) },
    { label: 'Copy HTML', run: copyHtml },
    { label: 'Copy CSS', run: copyCss },
    { label: 'Copy file and line', run: copyLocation },
    '-',
    { label: 'Select the whole screen', run: () => select([it.id]) },
    draft && '-',
    draft && { label: 'Delete', kbd: '⌫', danger: true, run: removePicked },
  ]);
}

/** The buttons on a screen's label: preview, history, variations. */
export function itemAction(act, id) {
  if (act === 'preview') return interact(id);
  if (act === 'history') return openCompare(id);
  if (act === 'variations') return variationsDialog(id);
}

export function itemMenu(e) {
  const list = S.sel.map(item).filter(Boolean);
  if (!list.length) return;
  const one = list.length === 1 ? list[0] : null;
  const frames = list.filter(isFrame);
  const ids = list.map((i) => i.id);
  menu(e.clientX != null ? at(e) : e, [
    one && isFrame(one) && { label: 'Preview', kbd: 'P', run: () => interact(one.id) },
    one && { label: 'Rename', run: () => rename(one) },
    { label: 'Duplicate', kbd: '⌘D', run: () => duplicate(ids) },
    { label: 'Copy', kbd: '⌘C', run: () => copyItems(ids) },
    one && isFrame(one) && { label: 'Copy as PNG', kbd: '⇧⌘C', run: () => copyPng(one.id) },
    frames.length && { label: frames.length > 1 ? `Export ${frames.length} screens as PNG` : 'Export as PNG', kbd: '⇧⌘E', run: () => exportItems(frames.map((f) => f.id)) },
    frames.length && { label: frames.length > 1 ? 'Export as one PDF' : 'Export as PDF', run: () => exportItems(frames.map((f) => f.id), { format: 'pdf' }) },
    '-',
    one?.variantOf && { label: 'Keep this variant', run: () => keepVariant(one.id) },
    (one?.kind === 'html' || one?.kind === 'jsx') && { label: 'Variations…', kbd: '⇧V', run: () => variationsDialog(one.id) },
    (one?.kind === 'html' || one?.kind === 'jsx') && { label: 'Compare with earlier versions', kbd: '⇧H', run: () => openCompare(one.id) },
    one?.kind === 'live' && { label: 'Fork to draft', run: () => forkLive(one) },
    one?.kind === 'live' && { label: 'Check for changes', run: () => checkLive(one) },
    '-',
    list.length > 1 && { label: 'Align left', kbd: '⌥A', run: () => align('left') },
    list.length > 1 && { label: 'Align top', kbd: '⌥W', run: () => align('top') },
    list.length > 2 && { label: 'Distribute horizontally', kbd: '⌃⌥H', run: () => distribute('x') },
    { label: 'Bring to front', kbd: ']', run: () => arrange('front') },
    { label: 'Send to back', kbd: '[', run: () => arrange('back') },
    '-',
    one && { label: 'Show in Finder', run: () => attempt(() => api('POST', '/api/reveal', { id: one.id })) },
    one && one.kind !== 'image' && { label: 'Open in editor', run: () => attempt(() => api('POST', '/api/reveal', { id: one.id, edit: true })) },
    '-',
    { label: list.length > 1 ? `Delete ${list.length} items` : 'Delete', kbd: '⌫', danger: true, run: () => remove(ids) },
  ]);
}
