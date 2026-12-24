import { S, isFrame, item, items, setPanel, setTool } from './store.js';
import { canEdit, CLOUD } from './cloud.js';
import { openAsk } from './agent/ask.js';
import { canAsk } from './agent/tasks.js';
import { atWork } from './agent/at-work.js';
import { followAgent } from './agent/details.js';
import { redo, undo } from './history.js';
import { copyItems, duplicate, remove } from './canvas/actions.js';
import { group, selectMatching, toggleHidden, toggleLock, unlockAll } from './canvas/arrange.js';
import { zoomTo } from './canvas/camera.js';
import { capturePage, captureView } from './canvas/capture.js';
import { openCompare } from './canvas/compare.js';
import { copyCss, copyHtml, copyJsx } from './canvas/edit.js';
import { copyPng, exportItems } from './canvas/exporting.js';
import { gridDialog, toggleGrid } from './canvas/grid.js';
import { toggleMinimap } from './canvas/minimap.js';
import { previewSomething } from './canvas/preview.js';
import { duplicatePicked, removePicked } from './canvas/structure.js';
import { variationsDialog } from './canvas/variants.js';
import { fitAll, fitSelection } from './canvas/view.js';
import { openWidths } from './canvas/widths.js';
import { sendComments } from './panels/handoff.js';
import { startReview } from './panels/review.js';
import { showShortcuts } from './panels/shortcuts.js';
import { setSide } from './panels/sidebar.js';
import { sync } from './panels/live.js';
import { toggleSide, toggleUi } from './panels/toolbar.js';

/** Every command by name, for the quick actions (⌘K). `when` hides one that would do nothing. A function, as the modules it draws on import each other. */

const el = () => !!S.element;
const screen = () => S.sel.length === 1 && isFrame(item(S.sel[0]));
const draft = () => screen() && ['html', 'jsx'].includes(item(S.sel[0]).kind);
const screens = () => S.sel.filter((id) => isFrame(item(id)));
const some = () => S.sel.length > 0 && !S.element;
const edits = () => canEdit();
const here = () => !CLOUD;

export const commands = () => [
  { label: 'Ask your agent', kbd: 'A', icon: 'agent', words: 'prompt task ai claude codex', run: () => openAsk(), when: canAsk },
  { label: 'Show tasks', icon: 'agent', words: 'agents running', run: () => setPanel('tasks', { reveal: true }), when: here },
  { label: 'Follow the agent at work', icon: 'agent', words: 'where focus ai claude codex', run: followAgent, when: () => atWork().some((a) => a.screens.length) },
  { label: 'Send the open comments to your agent', icon: 'send', run: () => sendComments(), when: () => here() && S.comments.some((c) => c.status === 'open') },
  { label: 'Review what your agent changed', kbd: '⇧R', icon: 'check', run: () => startReview() },

  { label: 'Copy screenshot of the screen', kbd: '⇧⌘C', icon: 'image', words: 'png picture capture', run: () => copyPng(S.sel[0]), when: () => here() && screen() },
  { label: 'Copy screenshot of the element', kbd: '⇧⌘C', icon: 'image', words: 'png picture capture', run: () => copyPng(S.element.item, S.element.anchor.selector), when: () => here() && el() },
  { label: 'Capture an area', kbd: '⇧C', icon: 'image', words: 'screenshot png picture', run: () => setTool('capture'), when: here },
  { label: 'Copy screenshot of the view', icon: 'image', words: 'png picture capture', run: captureView, when: here },
  { label: 'Copy screenshot of the whole page', icon: 'image', words: 'png picture capture', run: capturePage, when: here },
  { label: 'Save as PNG', kbd: '⇧⌘E', icon: 'image', words: 'export download screenshot', run: () => exportItems(screens()), when: () => here() && screens().length > 0 },
  { label: 'Save as PDF', icon: 'image', words: 'export download print', run: () => exportItems(screens(), { format: 'pdf' }), when: () => here() && screens().length > 0 },

  { label: 'Preview the screen', kbd: 'P', icon: 'play', words: 'play prototype browser', run: previewSomething },
  { label: 'See it at every width', kbd: 'W', icon: 'widths', words: 'responsive phone tablet desktop breakpoints', run: () => openWidths(), when: () => items().some(isFrame) },
  { label: 'Variations', kbd: '⇧V', icon: 'variants', words: 'directions alternatives', run: () => variationsDialog(S.sel[0]), when: () => edits() && draft() },
  { label: 'History of the screen', kbd: '⇧H', icon: 'clock', words: 'compare versions before after', run: () => openCompare(S.sel[0]), when: draft },
  { label: 'Sync live screens', kbd: '⇧S', icon: 'sync', run: sync, when: here },

  { label: 'New screen', kbd: 'F', icon: 'frame', words: 'frame artboard', run: () => setTool('frame'), when: edits },
  { label: 'Rectangle', kbd: 'R', icon: 'rect', words: 'draw box shape', run: () => setTool('rect'), when: edits },
  { label: 'Ellipse', kbd: 'O', icon: 'ellipse', words: 'draw circle shape', run: () => setTool('ellipse'), when: edits },
  { label: 'Line', kbd: 'L', icon: 'line', words: 'draw shape', run: () => setTool('line'), when: edits },
  { label: 'Text', kbd: 'T', icon: 'text', run: () => setTool('text'), when: edits },
  { label: 'Comment', kbd: 'C', icon: 'comment', run: () => setTool('comment') },
  { label: 'Note', kbd: 'N', icon: 'note', words: 'sticky', run: () => setTool('note'), when: edits },

  { label: 'Copy as HTML', kbd: '⌘C', icon: 'copy', run: () => copyHtml(), when: el },
  { label: 'Copy as JSX', icon: 'copy', words: 'react code', run: copyJsx, when: () => here() && el() },
  { label: 'Copy as CSS', icon: 'copy', words: 'code styles', run: copyCss, when: el },
  { label: 'Select all like this', kbd: '⌥⌘A', icon: 'select', words: 'matching similar', run: selectMatching, when: el },
  { label: 'Wrap in flex', kbd: '⇧A', icon: 'frame', words: 'auto layout stack', run: () => group({ flex: true }), when: () => edits() && el() },
  { label: 'Hide or show', kbd: '⇧⌘H', icon: 'eye', run: toggleHidden, when: () => edits() && el() },
  { label: 'Lock or unlock', kbd: '⇧⌘L', icon: 'lock', run: toggleLock, when: () => edits() && S.sel.length > 0 },
  { label: 'Unlock everything', kbd: '⇧⌥⌘L', icon: 'lock', run: unlockAll, when: edits },
  { label: 'Duplicate', kbd: '⌘D', icon: 'copy', run: () => (S.element ? duplicatePicked() : duplicate(S.sel)), when: () => edits() && S.sel.length > 0 },
  { label: 'Copy', kbd: '⌘C', icon: 'copy', run: () => copyItems(S.sel), when: some },
  { label: 'Delete', kbd: '⌫', icon: 'close', words: 'remove trash', run: () => (S.element ? removePicked() : remove(S.sel)), when: () => edits() && S.sel.length > 0 },
  { label: 'Undo', kbd: '⌘Z', icon: 'rotate', run: undo, when: edits },
  { label: 'Redo', kbd: '⇧⌘Z', icon: 'rotate', run: redo, when: edits },

  { label: 'Fit everything', kbd: '⇧1', icon: 'search', words: 'zoom', run: fitAll },
  { label: 'Fit the selection', kbd: '⇧2', icon: 'search', words: 'zoom', run: fitSelection, when: () => S.sel.length > 0 },
  { label: 'Actual size', kbd: '⌘0', icon: 'search', words: 'zoom 100%', run: () => zoomTo(1) },
  { label: 'Minimap', kbd: 'M', icon: 'image', words: 'overview map', run: () => toggleMinimap() },
  { label: 'Layout grid', kbd: '⌃G', icon: 'grid', words: 'columns guides', run: toggleGrid },
  { label: 'Layout grid settings', icon: 'grid', words: 'columns gutter margin', run: gridDialog },
  { label: 'Hide the interface', kbd: '⌘.', icon: 'eye', words: 'focus full screen', run: toggleUi },
  { label: 'Left panel', kbd: '⌘\\', icon: 'left', run: () => toggleSide('left') },
  { label: 'Right panel', kbd: '⇧⌘\\', icon: 'right', run: () => toggleSide('right') },
  { label: 'Tokens', kbd: '⌥3', icon: 'settings', words: 'colours variables', run: () => setSide('tokens') },
  { label: 'Components', kbd: '⌥2', icon: 'grid', run: () => setSide('components') },
  { label: 'Keyboard shortcuts', kbd: '?', icon: 'question', words: 'help keys', run: showShortcuts },
];
