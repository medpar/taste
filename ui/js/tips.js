import { h } from './dom.js';

/**
 * Tooltips in place of the system's: a small dark label under the control,
 * its shortcut in a lighter tone. A `title` like "Frame  F" (two spaces before
 * the keys) becomes the label "Frame" and the shortcut "F". The first one
 * waits a moment; the next ones, while the pointer moves along a toolbar,
 * show at once.
 */

const WAIT = 500;
const WARM = 600; // how long after a tip hides the next one shows at once
let tip = null;
let timer = 0;
let shownFor = null;
let hiddenAt = 0;

/** Moves the title to data-tip, so the browser does not show its own. */
function claim(el) {
  if (el.hasAttribute('title')) {
    const text = el.getAttribute('title');
    el.removeAttribute('title');
    if (!text) return null;
    el.dataset.tip = text;
    if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', text.split(/\s{2,}/)[0]);
  }
  return el.dataset.tip || null;
}

function hide() {
  clearTimeout(timer);
  if (tip) {
    tip.remove();
    tip = null;
    hiddenAt = performance.now();
  }
  shownFor = null;
}

function show(el, text) {
  hide();
  const [label, keys] = text.split(/\s{2,}/);
  tip = h('div.tip', { role: 'tooltip' }, h('span', {}, label), keys ? h('span.tip-keys', {}, keys) : null);
  document.body.append(tip);
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth;
  const ht = tip.offsetHeight;
  const below = r.bottom + 6 + ht < innerHeight - 6;
  tip.style.left = `${Math.round(Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6)))}px`;
  tip.style.top = `${Math.round(below ? r.bottom + 6 : r.top - ht - 6)}px`;
  shownFor = el;
}

export function initTips() {
  document.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.('[title], [data-tip]');
    if (el === shownFor) return;
    if (!el || el.closest('.menu, .tip') || el.matches(':disabled')) return hide();
    const text = claim(el);
    if (!text) return hide();
    const warm = tip || performance.now() - hiddenAt < WARM;
    hide();
    if (warm) show(el, text);
    else timer = setTimeout(() => el.isConnected && el.matches(':hover') && show(el, text), WAIT);
  });
  document.addEventListener('pointerout', (e) => {
    if (shownFor && !shownFor.contains(e.relatedTarget)) hide();
    else if (!e.relatedTarget) hide();
  });
  for (const type of ['pointerdown', 'keydown', 'wheel', 'blur']) addEventListener(type, hide, { capture: true, passive: true });
}
