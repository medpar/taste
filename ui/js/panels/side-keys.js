import { S, isFrame, item, items, on, select, setPage } from '../store.js';
import { reveal } from '../canvas/view.js';
import { hasLayers, layersShown, toggleLayers } from './layers.js';

/**
 * The arrows in the left panel: up and down go through the screens of the
 * page in order, or through the pages when a page was the last thing used
 * there; right goes in (from a page to its screens, from a screen to its
 * layers) and left comes back out. They work after a click or a Tab into a
 * list, and with nothing selected. What was picked on the canvas is moved by
 * the arrows instead, as is a layer.
 */

let list = null; // 'pages' or 'screens', while the panel has the arrows
let last = null; // the screen the arrows were on

const listOf = (el) => {
  const row = el?.closest?.('#left .row');
  return row?.dataset.page ? 'pages' : row?.dataset.id ? 'screens' : null;
};
/** Things that use the arrows themselves. */
const BUSY = '#right, dialog, [role="slider"], [role="separator"], [role="menu"], [role="listbox"]';
const idle = () => !S.sel.length && !S.comment && !S.interact && !document.activeElement?.closest?.(BUSY);

/** What takes the focus in the row of a screen (`data-id`) or a page (`data-page`). */
export function rowButton(attr, value) {
  const row = document.querySelector(`#left .row[${attr}="${CSS.escape(value)}"]`);
  return row?.matches('button') ? row : row?.querySelector('.row-main');
}

/** Puts the focus on a row once the panel is drawn again, for a screen reader and for what Tab does next. */
function focusRow(attr, value) {
  requestAnimationFrame(() => {
    const button = rowButton(attr, value);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: 'nearest' });
  });
}

function toScreen(it, extend) {
  const from = S.sel.at(-1);
  // Going back over what ⇧ added lets go of it again.
  const ids = !extend || !from ? [it.id] : S.sel.includes(it.id) ? [...S.sel.filter((id) => id !== from && id !== it.id), it.id] : [...S.sel, it.id];
  S.walking = true;
  list = 'screens';
  last = it.id;
  select(ids);
  reveal([it.id]);
  focusRow('data-id', it.id);
}

function stepScreen(by, extend) {
  const all = items();
  if (!all.length) return;
  const at = all.findIndex((i) => i.id === (S.sel.at(-1) ?? last));
  const next = all[at < 0 ? (by > 0 ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, at + by))];
  if (next.id !== S.sel.at(-1)) toScreen(next, extend);
}

function stepPage(by) {
  // As they are listed: a folded section is passed over.
  const all = [...document.querySelectorAll('#left .row[data-page]')].map((r) => r.dataset.page);
  const at = all.indexOf(S.page);
  const next = all[at < 0 ? (by > 0 ? 0 : all.length - 1) : at + by];
  if (!next) return;
  setPage(next);
  focusRow('data-page', next);
}

/** Returns true when the key was used. */
export function sideKey(e) {
  if (!/^Arrow/.test(e.key) || S.element || S.review || (!list && !idle())) return false;
  const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (list === 'pages') {
    if (by) stepPage(by);
    else if (e.key === 'ArrowRight' && items().length) toScreen(items()[0]);
    return true;
  }
  if (by) return stepScreen(by, e.shiftKey), true;
  if (!list) return false;
  const it = S.sel.length === 1 ? item(S.sel[0]) : null;
  if (!it) return true;
  const open = layersShown(it);
  if (e.key === 'ArrowRight' ? isFrame(it) && hasLayers(it) && !open : open) toggleLayers(it);
  else if (e.key === 'ArrowLeft') (list = 'pages'), focusRow('data-page', S.page);
  return true;
}

export function initSideKeys() {
  const press = (e) => {
    list = listOf(e.target);
    S.walking = false;
    // A press elsewhere takes the keyboard along: the canvas does not ask for the focus by itself.
    if (!list && listOf(document.activeElement)) document.activeElement.blur();
  };
  addEventListener('pointerdown', press, true);
  document.addEventListener('focusin', (e) => (list = listOf(e.target) || list));
  on('page', () => (last = null));
}
