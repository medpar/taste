import { openAsk } from '../agent/ask.js';
import { canAsk } from '../agent/tasks.js';
import { menu } from '../dom.js';
import { focusComment } from '../panels/inspect.js';
import { S, isLocked, select, setTool } from '../store.js';
import { alignElements, copyStyles, distributeElements, group, order, pasteStyles, selectMatching, selectSiblings, toggleHidden, toggleLock, ungroup } from './arrange.js';
import { copyCss, copyHtml, copyJsx, copyLocation, editPickedText, pickLayer, pickParent } from './edit.js';
import { copyPng, exportItems } from './exporting.js';
import { duplicatePicked, movePicked, pasteToReplace, removePicked } from './structure.js';

/** The right-click menu of the elements picked inside a screen. `stack` is what is under the pointer, front to back. */
export function elementMenu(at, it, stack = []) {
  const draft = (it.kind === 'html' || it.kind === 'jsx') && !isLocked(it);
  const many = S.elements.length > 1;
  const one = !many;
  const { node, anchor } = S.element;
  const abs = S.elements.filter((x) => x.node?.abs).length;
  menu(at, [
    canAsk() && { label: 'Ask your agent…', kbd: 'A', run: () => openAsk() },
    one && { label: 'Comment', kbd: 'C', run: focusComment },
    one && draft && node?.text != null && { label: 'Edit text', kbd: '↵', run: editPickedText },
    '-',
    { label: 'Copy', kbd: '⌘C', run: () => copyHtml() },
    {
      label: 'Copy as',
      items: [
        { label: 'HTML', kbd: '⌘C', run: () => copyHtml() },
        { label: 'JSX', run: copyJsx },
        one && { label: 'CSS', run: copyCss },
        draft && one && { label: 'Styles', kbd: '⌥⌘C', run: copyStyles },
        one && { label: 'File and line', run: copyLocation },
      ],
    },
    draft && { label: 'Paste styles', kbd: '⌥⌘V', run: pasteStyles },
    draft && one && { label: 'Paste to replace', run: pasteToReplace },
    draft && { label: 'Duplicate', kbd: '⌘D', run: duplicatePicked },
    {
      label: 'Screenshot',
      items: [
        one && { label: 'Copy this element', kbd: '⇧⌘C', run: () => copyPng(it.id, anchor.selector) },
        { label: 'Copy the whole screen', kbd: one ? null : '⇧⌘C', run: () => copyPng(it.id) },
        '-',
        one && { label: 'Save this element', run: () => exportItems([it.id], { selector: anchor.selector }) },
        { label: 'Save the whole screen', kbd: '⇧⌘E', run: () => exportItems([it.id]) },
        '-',
        { label: 'Capture an area…', kbd: '⇧C', run: () => setTool('capture') },
      ],
    },
    '-',
    {
      label: 'Select',
      items: [
        { label: 'Parent', kbd: 'Esc', run: pickParent },
        { label: 'Siblings', kbd: '⌘A', run: selectSiblings },
        one && { label: 'All like this', kbd: '⌥⌘A', run: selectMatching },
        { label: 'The whole screen', run: () => select([it.id]) },
        '-',
        ...stack.map((x) => ({ label: x.n, checked: S.elements.some((e) => e.i === x.i), run: () => pickLayer(it.id, x.i) })),
      ],
    },
    draft && {
      label: 'Arrange',
      items: [
        { label: many ? 'Group' : 'Wrap in a frame', kbd: '⌥⌘G', run: () => group() },
        { label: 'Wrap in flex', kbd: '⇧A', run: () => group({ flex: true }) },
        one && node?.kids > 0 && { label: 'Ungroup', kbd: '⇧⌘G', run: ungroup },
        '-',
        one && { label: 'Move up', kbd: '⌥↑', run: () => movePicked(-1), disabled: !node?.prev },
        one && { label: 'Move down', kbd: '⌥↓', run: () => movePicked(1), disabled: !node?.next },
        one && { label: 'Bring to front', kbd: ']', run: () => order('front') },
        one && { label: 'Send to back', kbd: '[', run: () => order('back') },
      ],
    },
    draft && {
      label: 'Align',
      items: [
        { label: 'Left', kbd: '⌥A', run: () => alignElements('left') },
        { label: 'Centre', kbd: '⌥H', run: () => alignElements('hcenter') },
        { label: 'Right', kbd: '⌥D', run: () => alignElements('right') },
        '-',
        { label: 'Top', kbd: '⌥W', run: () => alignElements('top') },
        { label: 'Middle', kbd: '⌥V', run: () => alignElements('vcenter') },
        { label: 'Bottom', kbd: '⌥S', run: () => alignElements('bottom') },
        abs > 2 && '-',
        abs > 2 && { label: 'Distribute across', kbd: '⌃⌥H', run: () => distributeElements('x') },
        abs > 2 && { label: 'Distribute down', kbd: '⌃⌥V', run: () => distributeElements('y') },
      ],
    },
    draft && { label: S.elements.every((x) => x.node?.lockedSelf) ? 'Unlock' : 'Lock', kbd: '⇧⌘L', run: toggleLock },
    draft && { label: S.elements.every((x) => x.node?.hidden) ? 'Show' : 'Hide', kbd: '⇧⌘H', run: toggleHidden },
    draft && '-',
    draft && { label: many ? `Delete ${S.elements.length} elements` : 'Delete', kbd: '⌫', danger: true, run: removePicked },
  ]);
}
