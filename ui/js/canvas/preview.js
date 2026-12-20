import { h } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, isFrame, item, items, on, select } from '../store.js';
import { viewRect } from './camera.js';
import { reveal, setHint } from './view.js';
import { stageEl } from './stage.js';
import { showShortcuts } from '../panels/shortcuts.js';

/**
 * Preview opens the player over the canvas: the screen at real size in a
 * browser-like window, where links and buttons go from screen to screen (see
 * ui/js/play/). It is the same page a browser tab opens at /play, so what you
 * try here is what anyone with the link sees. The canvas underneath stops
 * painting while it is open, and closing it selects the screen you ended on.
 */

let overlay = null;

/** The screens of the page, in the order the layer list shows them. */
const screens = () => items().filter(isFrame);
const still = matchMedia('(prefers-reduced-motion: reduce)');

export function interact(id) {
  const it = item(id);
  if (!it || !isFrame(it)) return;
  if (overlay) overlay.remove();
  S.interact = id;
  const frame = h('iframe.play-frame', { src: `play?s=${encodeURIComponent(id)}&embed=1`, 'aria-label': `Preview of ${it.title}`, allow: 'clipboard-read; clipboard-write; fullscreen', allowfullscreen: true });
  overlay = h('div.play-overlay', { role: 'dialog', 'aria-label': 'Preview' }, frame);
  // The tab row stays: in the Mac app it is the title bar, with the window's buttons.
  overlay.style.top = `${Math.max(0, document.querySelector('.app > .tabs')?.getBoundingClientRect().bottom || 0)}px`;
  document.body.append(overlay);
  document.documentElement.classList.add('is-playing');
  frame.addEventListener('load', () => frame.focus(), { once: true });
  emit('preview');
}

/** Closes the player. Returns whether it was open. `at` is the screen it ended on, to select. */
export function leaveInteract({ at = null } = {}) {
  if (!overlay) return false;
  const el = overlay;
  at ||= el._at;
  overlay = null;
  S.interact = null;
  document.documentElement.classList.remove('is-playing');
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), still.matches ? 0 : 160);
  const it = at && item(at);
  if (it) {
    select([it.id]);
    reveal([it.id]);
  }
  stageEl().focus();
  emit('preview');
  return true;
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

export const canPreview = () => items().some(isFrame);

/** The first time a screen is selected, a line says what a click inside it and P do. */
const TIP = 'taste.tip.screen';
function firstTip() {
  const it = S.sel.length === 1 && item(S.sel[0]);
  if (!it || !isFrame(it) || S.interact || S.tool !== 'select' || localStorage.getItem(TIP)) return;
  localStorage.setItem(TIP, '1');
  const el = setHint('Click inside ', h('b', {}, it.title), ' to pick an element, or drag to move the screen. ', h('kbd', {}, 'P'), ' previews it as in a browser: links and buttons work.');
  setTimeout(() => el?.isConnected && setHint(), 9000);
}

export function initPreview() {
  stageEl().append(h('button.stage-help', { title: 'Keyboard shortcuts  ?', 'aria-label': 'Keyboard shortcuts', onclick: showShortcuts }, icon('question')));
  on('sel', firstTip);
  // The player says when it closes, and on which screen.
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data?.tastePlay || e.source !== overlay?.querySelector('iframe')?.contentWindow) return;
    if (e.data.t === 'close') leaveInteract({ at: e.data.id });
    else if (e.data.t === 'at') overlay._at = e.data.id;
  });
  on('page', () => leaveInteract());
}
