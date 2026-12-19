import { closeMenu, isTyping } from './dom.js';
import { S, isFrame, item, items, select, setPanel, setTool } from './store.js';
import { zoomBy, zoomTo } from './canvas/camera.js';
import { setSpace } from './canvas/pointer.js';
import { editNote, fitAll, fitSelection, interact, leaveInteract, nudge } from './canvas/view.js';
import { closeComposer } from './canvas/tools.js';
import { duplicate, remove } from './panels/inspect.js';
import { reviewKey, startReview, stopReview } from './panels/review.js';
import { sync, toggleSide } from './panels/toolbar.js';

/** Every shortcut in one place. Single letters pick tools; the rest follow the usual canvas conventions. */

const TOOL = { v: 'select', c: 'comment', n: 'note', h: 'hand' };
const ARROW = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function escape() {
  if (closeComposer()) return;
  if (leaveInteract()) return;
  if (S.tool !== 'select') return setTool('select');
  if (stopReview()) return;
  if (S.sel.length || S.comment || S.element) select([]);
}

function down(e) {
  if (e.key === ' ' && !isTyping()) {
    e.preventDefault();
    return setSpace(true);
  }
  const mod = e.metaKey || e.ctrlKey;
  if (isTyping()) return;
  if (document.querySelector('.scrim')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (mod) {
    if (k === '=' || k === '+') zoomBy(1.25);
    else if (k === '-') zoomBy(0.8);
    else if (k === '0') zoomTo(1);
    else if (k === '\\') toggleSide('left');
    else if (k === '.') toggleSide('right');
    else if (k === 'a') select(items().map((i) => i.id));
    else if (k === 'd' && S.sel.length === 1) duplicate(S.sel[0]);
    else return;
    return e.preventDefault();
  }
  if (e.altKey) return;

  if (k === 'Escape') {
    closeMenu();
    return escape();
  }
  if (e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) return e.code === 'Digit1' ? fitAll() : fitSelection();
  if (reviewKey(e)) return e.preventDefault();

  if (TOOL[k] && !e.shiftKey) return setTool(TOOL[k]);
  if (k === 'r' && !e.shiftKey) return startReview();
  if (k === 's' && e.shiftKey) return sync();
  if (k === 'i') return setPanel('inspect');
  if (k === 't') return setPanel('tokens');
  if (k === 'Enter' && S.sel.length === 1 && S.tool === 'select') {
    const it = item(S.sel[0]);
    if (it && isFrame(it)) interact(it.id);
    else if (it?.kind === 'note') editNote(it);
    return e.preventDefault();
  }
  if ((k === 'Backspace' || k === 'Delete') && S.sel.length) {
    e.preventDefault();
    return remove(S.sel);
  }
  if (ARROW[k] && S.sel.length) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    return nudge(ARROW[k][0] * step, ARROW[k][1] * step);
  }
}

export function initKeys() {
  addEventListener('keydown', down);
  addEventListener('keyup', (e) => e.key === ' ' && setSpace(false));
  addEventListener('blur', () => setSpace(false));
}
