import { closeMenu, isTyping } from './dom.js';
import { redo, undo } from './history.js';
import { S, isFrame, item, items, select, setPanel, setTool } from './store.js';
import { align, arrange, copyItems, distribute, duplicate, remove } from './canvas/actions.js';
import { zoomBy, zoomTo } from './canvas/camera.js';
import { copyHtml, editPickedText, pickLayer, pickParent, setStyle, setAttrs } from './canvas/edit.js';
import { cutPicked, duplicatePicked, movePicked, navigate, removePicked } from './canvas/structure.js';
import { captureItems } from './canvas/capture.js';
import { copyPng, exportItems } from './canvas/exporting.js';
import { itemMenu } from './canvas/menus.js';
import { setSpace } from './canvas/pointer.js';
import { editNote, fitAll, fitSelection, leaveInteract, nudge } from './canvas/view.js';
import { previewSomething } from './canvas/preview.js';
import { closeComposer } from './canvas/tools.js';
import { setMeasure } from './canvas/stage.js';
import { closeAsk, openAsk } from './agent/ask.js';
import { closePalette, openPalette } from './palette.js';
import { reviewKey, startReview, stopReview } from './panels/review.js';
import { commentKey } from './panels/comment-keys.js';
import { compareKey, openCompare } from './canvas/compare.js';
import { variationsDialog } from './canvas/variants.js';
import { sync } from './panels/live.js';
import { toggleSide, toggleUi } from './panels/toolbar.js';
import { setSide } from './panels/sidebar.js';
import { initSideKeys, sideKey } from './panels/side-keys.js';
import { showShortcuts } from './panels/shortcuts.js';
import { stepTab } from './panels/tabs.js';
import { shaderAttrs } from './panels/design/shader.js';
import { alignElements, copyStyles, distributeElements, group, nudgeElements, order, pasteStyles, removeFlex, selectMatching, selectSiblings, setOpacity, toggleHidden, toggleLock, ungroup, unlockAll } from './canvas/arrange.js';
import { fit } from './canvas/camera.js';
import { toggleGrid } from './canvas/grid.js';
import { toggleMinimap } from './canvas/minimap.js';
import { closeWidths, openWidths, showingWidths } from './canvas/widths.js';
import { around } from './canvas/items.js';

/** Every shortcut in one place. Single letters pick tools; the rest follow the usual canvas conventions. */

const TOOL = { v: 'select', c: 'comment', n: 'note', h: 'hand', f: 'frame', r: 'rect', o: 'ellipse', l: 'line', t: 'text', z: 'zoom' };
// Option changes the character a letter types on a Mac, so these go by key position.
const ALIGN = { KeyA: 'left', KeyD: 'right', KeyW: 'top', KeyS: 'bottom', KeyH: 'hcenter', KeyV: 'vcenter' };
const ARROW = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function escape() {
  if (closePalette() || closeWidths() || closeComposer() || closeAsk()) return;
  if (leaveInteract()) return;
  if (S.tool !== 'select') return setTool('select');
  if (stopReview()) return;
  if (S.comment) return select(S.sel, S.element ? { element: S.element } : {});
  if (S.element) return pickParent();
  if (S.sel.length || S.comment) select([]);
}

const textSelected = () => !!getSelection()?.toString();

function down(e) {
  if (e.key === 'Alt' && !isTyping()) setMeasure(true);
  if (e.key === ' ' && !isTyping()) {
    e.preventDefault();
    return setSpace(true);
  }
  const mod = e.metaKey || e.ctrlKey;
  if (isTyping()) return;
  if (document.querySelector('.scrim')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  // ⌃Tab and ⌃⇧Tab move between the tabs at the top (a browser keeps them for its own tabs).
  if (e.ctrlKey && !e.metaKey && k === 'Tab') return e.preventDefault(), stepTab(e.shiftKey ? -1 : 1);
  if (mod) {
    const frame = S.sel.length === 1 && isFrame(item(S.sel[0])) ? S.sel[0] : null;
    if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === 'KeyG') return e.preventDefault(), toggleGrid();
    if (k === 'k' && !e.shiftKey && !e.altKey) return e.preventDefault(), openPalette();
    // Lock, hide, group and styles go by key position, as Option changes the letter a key types.
    if (e.code === 'KeyL' && e.shiftKey) return e.preventDefault(), e.altKey ? unlockAll() : toggleLock();
    if (e.code === 'KeyH' && e.shiftKey && S.element) return e.preventDefault(), toggleHidden();
    if (e.code === 'KeyG' && e.altKey && !e.shiftKey && S.element) return e.preventDefault(), group();
    if (e.code === 'KeyG' && e.shiftKey && S.element) return e.preventDefault(), ungroup();
    if (e.code === 'KeyC' && e.altKey && S.element) return e.preventDefault(), copyStyles();
    if (e.code === 'KeyV' && e.altKey && S.element) return e.preventDefault(), pasteStyles();
    if ((k === ']' || k === '[') && S.element) return e.preventDefault(), order(k === ']' ? 'forward' : 'backward');
    if (e.code === 'KeyA' && e.altKey && S.element) return e.preventDefault(), selectMatching();
    if (k === 'a' && S.element && !e.shiftKey) return e.preventDefault(), selectSiblings();
    if (k === 'z' && !e.shiftKey) undo();
    else if ((k === 'z' && e.shiftKey) || k === 'y') redo();
    else if (k === '=' || k === '+') zoomBy(1.25);
    else if (k === '-') zoomBy(0.8);
    else if (k === '0') zoomTo(1);
    else if (k === '\\') toggleSide(e.shiftKey ? 'right' : 'left');
    else if (k === '.') toggleUi();
    else if (k === 'a') select(items().map((i) => i.id));
    else if (k === 'd' && S.element) duplicatePicked();
    else if (k === 'd' && S.sel.length) duplicate(S.sel);
    else if (k === 'c' && e.shiftKey && frame) copyPng(frame, S.element?.item === frame ? S.element.anchor.selector : undefined);
    else if (k === 'c' && e.shiftKey && S.sel.length > 1) captureItems(S.sel);
    else if (k === 'c' && !e.shiftKey && S.element && !textSelected()) copyHtml();
    else if (k === 'c' && !e.shiftKey && S.sel.length && !textSelected()) copyItems(S.sel);
    else if (k === 'x' && S.element && !textSelected()) cutPicked();
    else if (k === 'x' && S.sel.length && !textSelected()) copyItems(S.sel).then((ok) => ok && remove([...S.sel]));
    else if (k === 'e' && e.shiftKey && S.sel.length) exportItems(S.sel.filter((id) => isFrame(item(id))));
    else return;
    return e.preventDefault();
  }
  if (e.altKey && e.ctrlKey && (e.code === 'KeyH' || e.code === 'KeyV')) return e.preventDefault(), S.element ? distributeElements(e.code === 'KeyH' ? 'x' : 'y') : distribute(e.code === 'KeyH' ? 'x' : 'y');
  if (e.altKey && ALIGN[e.code] && !e.shiftKey && S.element) return e.preventDefault(), alignElements(ALIGN[e.code]);
  if (e.altKey && ALIGN[e.code] && S.sel.length > 1) return e.preventDefault(), align(ALIGN[e.code]);
  if (e.altKey && e.shiftKey && e.code === 'KeyA' && S.element) return e.preventDefault(), removeFlex();
  if (e.altKey && S.element && (k === 'ArrowUp' || k === 'ArrowDown')) return e.preventDefault(), movePicked(k === 'ArrowUp' ? -1 : 1);
  const SIDE = { Digit1: 'design', Digit2: 'components', Digit3: 'tokens' };
  if (e.altKey && SIDE[e.code]) return e.preventDefault(), setSide(SIDE[e.code]);
  // ⌥P and ⌥C toggle Absolute position and Clip content on the picked element, as Paper does.
  if (e.altKey && S.element && (e.code === 'KeyP' || e.code === 'KeyC')) {
    e.preventDefault();
    const st = S.element.styles || {};
    if (e.code === 'KeyP') return setStyle('position', /absolute/.test(st.position || '') ? null : 'absolute');
    return setStyle('overflow', /hidden|clip/.test(st.overflow || '') ? null : 'hidden');
  }
  if (e.altKey) return;
  if (compareKey(e)) return e.preventDefault();

  if (k === 'Escape') {
    closeMenu();
    // ⇧Esc lets go of everything at once.
    if (e.shiftKey) return select([]);
    return escape();
  }
  if (k === 'a' && e.shiftKey && S.element) return e.preventDefault(), group({ flex: true });
  // 1 to 9 and 0 set the picked elements' opacity.
  if (S.element && !e.shiftKey && /^Digit\d$/.test(e.code)) return e.preventDefault(), setOpacity(+e.code.slice(5));
  if (e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
    if (e.code === 'Digit2' && S.element) {
      const it = item(S.element.item);
      const b = around(S.elements.map((x) => x.rect).filter(Boolean));
      return it && fit({ x: it.x + b[0], y: it.y + b[1], w: b[2], h: b[3] }, { max: 4, pad: 96 });
    }
    return e.code === 'Digit1' ? fitAll() : fitSelection();
  }
  if (reviewKey(e)) return e.preventDefault();
  if (sideKey(e)) return e.preventDefault();
  if (commentKey(e)) return e.preventDefault();

  if (e.key === '?') return showShortcuts();
  if (k === 'p' && !e.shiftKey) return S.interact ? leaveInteract() : previewSomething();
  // A asks an agent about what is picked. The key itself must not land in the box it opens.
  if (k === 'a' && !e.shiftKey) return e.preventDefault(), openAsk();
  if (k === 'c' && e.shiftKey) return setTool('capture');
  if (TOOL[k] && !e.shiftKey) return setTool(TOOL[k]);
  if (k === 'r' && e.shiftKey) return startReview();
  if (k === 's' && e.shiftKey) return sync();
  // S, as in Paper: a shader fill on the picked element.
  if (k === 's' && S.element && !e.shiftKey) return setAttrs(shaderAttrs()), setPanel('inspect');
  if (k === 'h' && e.shiftKey && S.sel.length === 1) return openCompare(S.sel[0]);
  if (k === 'v' && e.shiftKey && S.sel.length === 1) return e.preventDefault(), variationsDialog(S.sel[0]);
  if (k === 'w' && !e.shiftKey) return showingWidths() ? closeWidths() : openWidths();
  if (k === 'm' && !e.shiftKey) return toggleMinimap();
  if (k === 'i') return setPanel('inspect');
  if (k === 't' && e.shiftKey) return setSide('tokens');
  if (k === 'Tab' && S.element) return e.preventDefault(), navigate(e.shiftKey ? 'prev' : 'next');
  if ((k === ']' || k === '[') && S.element) return order(k === ']' ? 'front' : 'back');
  if (k === ']' || k === '[') return arrange(k === ']' ? 'front' : 'back');
  if (k === 'ContextMenu' && S.sel.length) return itemMenu(document.querySelector(`.item[data-id="${CSS.escape(S.sel[0])}"]`)?.getBoundingClientRect() || { x: 200, y: 200 });
  if (k === 'Enter' && S.element && e.shiftKey) return e.preventDefault(), navigate('parent');
  if (k === 'Enter' && S.sel.length === 1 && S.tool === 'select') {
    e.preventDefault();
    if (S.element) return editPickedText() || navigate('child');
    const it = item(S.sel[0]);
    // Into the screen: its outermost element, as Enter goes into an element's children.
    if (it && isFrame(it)) pickLayer(it.id, 0);
    else if (it?.kind === 'note') editNote(it);
    return;
  }
  if ((k === 'Backspace' || k === 'Delete') && S.element) return e.preventDefault(), removePicked();
  if ((k === 'Backspace' || k === 'Delete') && S.sel.length) {
    e.preventDefault();
    return remove(S.sel);
  }
  // With an element picked, arrows move an absolute one by a pixel, and one in a flow along it among its siblings.
  if (ARROW[k] && S.element) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    return nudgeElements(ARROW[k][0] * step, ARROW[k][1] * step);
  }
  if (ARROW[k] && S.sel.length) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    return nudge(ARROW[k][0] * step, ARROW[k][1] * step);
  }
}

export function initKeys() {
  initSideKeys();
  addEventListener('keydown', down);
  addEventListener('keyup', (e) => {
    if (e.key === ' ') setSpace(false);
    if (e.key === 'Alt') setMeasure(false);
  });
  addEventListener('blur', () => (setSpace(false), setMeasure(false)));
  document.addEventListener('visibilitychange', () => document.hidden && (setSpace(false), setMeasure(false)));
}
