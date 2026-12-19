import { h } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, isFrame, item, items, on, select } from '../store.js';
import { cam, fit, moveTo, viewRect } from './camera.js';
import * as frames from './frames.js';
import { lod, paint, stageEl } from './stage.js';
import { setHint } from './view.js';
import { showShortcuts } from '../panels/shortcuts.js';

/**
 * Preview: the pointer goes into one screen, to scroll, hover and click
 * through it as in a browser. The rest of the canvas dims, the screen fills
 * the view, and a bar at the top says so, with the way out and the way to the
 * next screen. Leaving puts the view back where it was.
 */

let bar = null;
let before = null;

/** The screens of the page, in the order the layer list shows them. */
const screens = () => items().filter(isFrame);

export function interact(id) {
  const it = item(id);
  if (!it || !isFrame(it)) return;
  if (S.interact && S.interact !== id) frames.send(S.interact, { t: 'motion', on: false });
  if (!S.interact) before = { ...cam };
  S.interact = id;
  frames.send(id, { t: 'motion', on: true });
  select([id]);
  stageEl().classList.add('is-previewing');
  setHint();
  // Room above for the bar and the screen's name.
  fit(it, { pad: 80, max: 1 });
  lod();
  paint();
  drawBar(it);
  emit('preview');
}

/** Leaves the preview. `stay` keeps the view where it is, for a click that goes on to select something. */
export function leaveInteract({ stay = false } = {}) {
  if (!S.interact && !bar) return false;
  if (S.interact) frames.send(S.interact, { t: 'motion', on: false });
  S.interact = null;
  stageEl().classList.remove('is-previewing');
  bar?.remove();
  bar = null;
  if (before && !stay) moveTo(before);
  before = null;
  paint();
  stageEl().focus();
  emit('preview');
  return true;
}

/** The next screen (1) or the previous one (-1), staying in preview. */
export function stepPreview(d) {
  const list = screens();
  const i = list.findIndex((x) => x.id === S.interact);
  const next = list[(i + d + list.length) % list.length];
  if (next && next.id !== S.interact) interact(next.id);
}

/** Previews the selected screen, or else the one nearest the middle of the view. */
export function previewSomething() {
  const sel = S.sel.length === 1 && item(S.sel[0]);
  if (sel && isFrame(sel)) return interact(sel.id);
  const v = viewRect();
  const mid = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
  const near = screens().sort((a, b) => dist(a, mid) - dist(b, mid))[0];
  if (near) interact(near.id);
}

const dist = (it, p) => Math.hypot(it.x + it.w / 2 - p.x, it.y + it.h / 2 - p.y);

export const canPreview = () => screens().length > 0;

function drawBar(it) {
  const list = screens();
  const i = list.findIndex((x) => x.id === it.id);
  const next = list.length > 1;
  bar?.remove();
  bar = h(
    'div.preview-bar',
    { role: 'status' },
    h('span.preview-what', {}, icon('play', 12), 'Previewing ', h('b', {}, it.title)),
    h('span.preview-how', {}, 'Scroll, hover and click as in a browser'),
    next
      ? h(
          'span.preview-nav',
          {},
          h('button', { title: 'Previous screen  ←', 'aria-label': 'Previous screen', onclick: () => stepPreview(-1) }, icon('prev', 14)),
          h('span', {}, `${i + 1} of ${list.length}`),
          h('button', { title: 'Next screen  →', 'aria-label': 'Next screen', onclick: () => stepPreview(1) }, icon('next', 14)),
        )
      : null,
    h('button.preview-exit', { title: 'Back to editing  Esc', onclick: () => leaveInteract() }, 'Exit preview', h('kbd', {}, 'Esc')),
  );
  stageEl().append(bar);
}

/** The first time a screen is selected, a line says what a click inside it and P do. */
const TIP = 'taste.tip.screen';
function firstTip() {
  const it = S.sel.length === 1 && item(S.sel[0]);
  if (!it || !isFrame(it) || S.interact || S.tool !== 'select' || localStorage.getItem(TIP)) return;
  localStorage.setItem(TIP, '1');
  const el = setHint('Click inside ', h('b', {}, it.title), ' to pick an element. ', h('kbd', {}, 'P'), ' previews it: scroll and click as in a browser.');
  setTimeout(() => el?.isConnected && setHint(), 9000);
}

export function initPreview() {
  stageEl().append(h('button.stage-help', { title: 'Keyboard shortcuts  ?', 'aria-label': 'Keyboard shortcuts', onclick: showShortcuts }, icon('question')));
  on('sel', firstTip);
  // Another tool, page or screen list ends the preview.
  on('tool', () => S.tool !== 'select' && leaveInteract({ stay: true }));
  on('page', () => leaveInteract({ stay: true }));
  // A screen deleted or renamed while in preview: the bar follows, or the preview ends.
  on('state', () => {
    const it = S.interact && item(S.interact);
    if (it) drawBar(it);
    else if (bar) leaveInteract({ stay: true });
  });
}
