import { openAsk } from '../agent/ask.js';
import { canAsk } from '../agent/tasks.js';
import { api } from '../api.js';
import { attempt, menu } from '../dom.js';
import { S, isFrame, isLocked, item, items, select, setTool } from '../store.js';
import { align, arrange, copyItems, distribute, duplicate, newScreen, remove } from './actions.js';
import { toWorld } from './camera.js';
import { captureItems, capturePage, captureView } from './capture.js';
import { setElement } from './edit.js';
import { lockItems } from './arrange.js';
import { pickUnder } from './press.js';
import { copyPng, exportItems } from './exporting.js';
import { checkLive, forkLive, pasteFromClipboard } from './commands.js';
import * as frames from './frames.js';
import { elementMenu } from './menu-element.js';
import { fitAll, interact, rename } from './view.js';
import { openCompare } from './compare.js';
import { keepVariant, variationsDialog } from './variants.js';
import { openWidths } from './widths.js';
import { signIn } from '../panels/live.js';

/** The right-click menus on the canvas and on its items; an element inside a screen has its own (menu-element.js). */

const at = (e) => ({ x: e.clientX, y: e.clientY });

export async function openMenu(e) {
  const itemEl = e.target.closest('.item');
  const it = itemEl ? item(itemEl.dataset.id) : null;
  if (!it) return canvasMenu(e);
  const p = toWorld(e.clientX, e.clientY);
  const [x, y] = [p.x - it.x, p.y - it.y];
  // On a screen that is selected itself, the menu is the screen's. Otherwise a right-click inside a screen
  // picks the element under it first, as a click would, unless it is on one already picked.
  const itself = S.sel.includes(it.id) && !S.element;
  if (isFrame(it) && S.tool === 'select' && !itself && !e.target.closest('.item-label')) {
    const onPicked = S.element?.item === it.id && S.elements.some((n) => n.rect && x >= n.rect[0] && x <= n.rect[0] + n.rect[2] && y >= n.rect[1] && y <= n.rect[1] + n.rect[3]);
    if (!onPicked) {
      const g = await pickUnder(it, e);
      if (g?.r) setElement(it.id, g.r);
    }
    if (S.element?.item === it.id) return elementMenu(at(e), it, (await frames.stack(it.id, x, y))?.stack);
  }
  if (!S.sel.includes(it.id) || S.element) select([it.id]);
  itemMenu(e);
}

function canvasMenu(e) {
  const p = toWorld(e.clientX, e.clientY);
  const none = !items().length;
  menu(at(e), [
    canAsk() && { label: 'Ask your agent…', kbd: 'A', run: () => openAsk() },
    canAsk() && '-',
    { label: 'Paste', kbd: '⌘V', run: () => pasteFromClipboard() },
    { label: 'New screen here', kbd: 'F', run: () => newScreen({ x: p.x, y: p.y }) },
    { label: 'Add a note', kbd: 'N', run: () => setTool('note') },
    '-',
    {
      label: 'Screenshot',
      disabled: none,
      items: [
        { label: 'Capture an area…', kbd: '⇧C', run: () => setTool('capture') },
        { label: 'Copy what is in view', run: captureView },
        { label: 'Copy the whole page', run: capturePage },
        '-',
        { label: 'Save every screen as PNG', run: () => exportItems(items().filter(isFrame).map((f) => f.id)) },
        { label: 'Save every screen in one PDF', run: () => exportItems(items().filter(isFrame).map((f) => f.id), { format: 'pdf' }) },
      ],
    },
    '-',
    { label: 'Select all', kbd: '⌘A', run: () => select(items().map((i) => i.id)), disabled: none },
    { label: 'Fit everything', kbd: '⇧1', run: fitAll, disabled: none },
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
  const screens = list.filter(isFrame);
  const ids = list.map((i) => i.id);
  const draft = one?.kind === 'html' || one?.kind === 'jsx';
  const n = screens.length;
  const shots = screens.map((f) => f.id);
  menu(e.clientX != null ? at(e) : e, [
    n > 0 && canAsk() && { label: 'Ask your agent…', kbd: 'A', run: () => openAsk() },
    one && isFrame(one) && { label: 'Preview', kbd: 'P', run: () => interact(one.id) },
    one && isFrame(one) && { label: 'See it at every width', kbd: 'W', run: () => openWidths(one.id) },
    one && { label: 'Rename', run: () => rename(one) },
    '-',
    n === 1 && { label: 'Copy screenshot', kbd: '⇧⌘C', run: () => copyPng(shots[0]) },
    n > 1 && { label: `Copy screenshot of ${n} screens`, kbd: '⇧⌘C', run: () => captureItems(ids) },
    n > 0 && {
      label: 'Save screenshot',
      items: [
        { label: n > 1 ? `${n} PNGs` : 'PNG', kbd: '⇧⌘E', run: () => exportItems(shots) },
        { label: n > 1 ? `${n} PNGs at 1×` : 'PNG at 1×', run: () => exportItems(shots, { scale: 1 }) },
        { label: n > 1 ? `${n} PNGs at 3×` : 'PNG at 3×', run: () => exportItems(shots, { scale: 3 }) },
        { label: 'JPG', run: () => exportItems(shots, { format: 'jpg' }) },
        { label: 'WebP', run: () => exportItems(shots, { format: 'webp' }) },
        { label: n > 1 ? 'One PDF' : 'PDF', run: () => exportItems(shots, { format: 'pdf' }) },
      ],
    },
    '-',
    { label: 'Copy', kbd: '⌘C', run: () => copyItems(ids) },
    { label: 'Duplicate', kbd: '⌘D', run: () => duplicate(ids) },
    one?.variantOf && { label: 'Keep this variant', run: () => keepVariant(one.id) },
    draft && { label: 'Variations…', kbd: '⇧V', run: () => variationsDialog(one.id) },
    draft && { label: 'Compare with earlier versions', kbd: '⇧H', run: () => openCompare(one.id) },
    one?.kind === 'live' && { label: 'Fork to draft', run: () => forkLive(one) },
    one?.kind === 'live' && { label: 'Check for changes', run: () => checkLive(one) },
    one?.kind === 'live' && { label: one.signIn ? 'Sign in to this app…' : 'Open this app to sign in…', run: () => signIn(one) },
    '-',
    list.length > 1 && {
      label: 'Align',
      items: [
        { label: 'Left', kbd: '⌥A', run: () => align('left') },
        { label: 'Centre', kbd: '⌥H', run: () => align('hcenter') },
        { label: 'Right', kbd: '⌥D', run: () => align('right') },
        '-',
        { label: 'Top', kbd: '⌥W', run: () => align('top') },
        { label: 'Middle', kbd: '⌥V', run: () => align('vcenter') },
        { label: 'Bottom', kbd: '⌥S', run: () => align('bottom') },
        list.length > 2 && '-',
        list.length > 2 && { label: 'Distribute across', kbd: '⌃⌥H', run: () => distribute('x') },
        list.length > 2 && { label: 'Distribute down', kbd: '⌃⌥V', run: () => distribute('y') },
      ],
    },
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
