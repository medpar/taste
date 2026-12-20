import { api } from '../api.js';
import { attempt, menu } from '../dom.js';
import { S, isFrame, isLocked, item, items, select, setPanel, setTool } from '../store.js';
import { align, arrange, copyItems, distribute, duplicate, newScreen, remove } from './actions.js';
import { toWorld } from './camera.js';
import { copyCss, copyHtml, copyLocation, editPickedText, pickParent, setElement } from './edit.js';
import { alignElements, copyStyles, distributeElements, group, lockItems, pasteStyles, toggleHidden, toggleLock, ungroup } from './arrange.js';
import { pickUnder } from './press.js';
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
  // A right-click inside a screen picks the element under it first, as a click would, unless it is on one already picked.
  if (isFrame(it) && S.tool === 'select' && !e.target.closest('.item-label')) {
    const p = toWorld(e.clientX, e.clientY);
    const onPicked = S.element?.item === it.id && S.elements.some((x) => x.rect && p.x - it.x >= x.rect[0] && p.x - it.x <= x.rect[0] + x.rect[2] && p.y - it.y >= x.rect[1] && p.y - it.y <= x.rect[1] + x.rect[3]);
    if (!onPicked) {
      const g = await pickUnder(it, e);
      if (g?.r) setElement(it.id, g.r);
    }
    if (S.element?.item === it.id) return elementMenu(e, it);
  }
  if (!S.sel.includes(it.id) || S.element) select([it.id]);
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
  const draft = (it.kind === 'html' || it.kind === 'jsx') && !isLocked(it);
  const many = S.elements.length > 1;
  const one = !many;
  const abs = S.elements.filter((x) => x.node?.abs).length;
  menu(at(e), [
    one && { label: 'Comment on this', kbd: 'C', run: () => setPanel('inspect') },
    one && draft && S.element.node?.text != null && { label: 'Edit text', kbd: '↵', run: editPickedText },
    { label: 'Select parent', kbd: 'Esc', run: pickParent },
    '-',
    draft && one && { label: 'Duplicate', kbd: '⌘D', run: duplicatePicked },
    draft && { label: many ? 'Group' : 'Wrap in frame', kbd: '⌥⌘G', run: () => group() },
    draft && { label: 'Wrap in flex', kbd: '⇧A', run: () => group({ flex: true }) },
    draft && one && S.element.node?.kids > 0 && { label: 'Ungroup', kbd: '⇧⌘G', run: ungroup },
    draft && one && { label: 'Move up', kbd: '⌘[', run: () => movePicked(-1), disabled: !S.element.node?.prev },
    draft && one && { label: 'Move down', kbd: '⌘]', run: () => movePicked(1), disabled: !S.element.node?.next },
    draft && '-',
    draft && { label: 'Align left', kbd: '⌥A', run: () => alignElements('left') },
    draft && { label: 'Align centre', kbd: '⌥H', run: () => alignElements('hcenter') },
    draft && { label: 'Align top', kbd: '⌥W', run: () => alignElements('top') },
    draft && { label: 'Align middle', kbd: '⌥V', run: () => alignElements('vcenter') },
    draft && abs > 2 && { label: 'Distribute horizontally', kbd: '⌃⌥H', run: () => distributeElements('x') },
    draft && '-',
    draft && { label: S.elements.every((x) => x.node?.lockedSelf) ? 'Unlock' : 'Lock', kbd: '⇧⌘L', run: toggleLock },
    draft && { label: S.elements.every((x) => x.node?.hidden) ? 'Show' : 'Hide', kbd: '⇧⌘H', run: toggleHidden },
    draft && one && { label: 'Copy styles', kbd: '⌥⌘C', run: copyStyles },
    draft && { label: 'Paste styles', kbd: '⌥⌘V', run: pasteStyles },
    '-',
    one && { label: 'Copy as PNG', kbd: '⇧⌘C', run: () => copyPng(it.id, S.element.anchor.selector) },
    one && { label: 'Copy HTML', run: copyHtml },
    one && { label: 'Copy CSS', run: copyCss },
    one && { label: 'Copy file and line', run: copyLocation },
    '-',
    { label: 'Select the whole screen', run: () => select([it.id]) },
    draft && '-',
    draft && { label: many ? `Delete ${S.elements.length} elements` : 'Delete', kbd: '⌫', danger: true, run: removePicked },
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
    { label: list.every((x) => x.locked) ? 'Unlock' : 'Lock', kbd: '⇧⌘L', run: () => lockItems(list, !list.every((x) => x.locked)) },
    { label: 'Bring to front', kbd: ']', run: () => arrange('front') },
    { label: 'Send to back', kbd: '[', run: () => arrange('back') },
    '-',
    one && { label: 'Show in Finder', run: () => attempt(() => api('POST', '/api/reveal', { id: one.id })) },
    one && one.kind !== 'image' && { label: 'Open in editor', run: () => attempt(() => api('POST', '/api/reveal', { id: one.id, edit: true })) },
    '-',
    { label: list.length > 1 ? `Delete ${list.length} items` : 'Delete', kbd: '⌫', danger: true, run: () => remove(ids), disabled: list.every(isLocked) },
  ]);
}
