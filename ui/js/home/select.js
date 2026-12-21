import { h, isTyping } from '../dom.js';

/**
 * Picking several designs at once: the box on each card and row, ⌘- or
 * shift-click, ⌘A for all, Escape to let go. While any are picked, a plain
 * click picks too. What to do with them is in bulk.js.
 */

const picked = new Set();
let last = null; // where a shift-click range starts
let shown = []; // the designs on screen, in order
const on = { change: () => {}, remove: () => {} };

export const pickedRepos = () => [...picked];
export const isPicked = (d) => picked.has(d.repo);
export const picking = () => picked.size > 0;
export const allPicked = () => shown.length > 0 && shown.every((d) => picked.has(d.repo));

/** Each render says which designs are on screen; a picked one that left is let go. */
export function showing(list) {
  shown = list;
  const here = new Set(list.map((d) => d.repo));
  for (const repo of picked) if (!here.has(repo)) picked.delete(repo);
  if (last && !here.has(last)) last = null;
}

/** Marks what is picked without rebuilding the list, so focus and scroll stay. */
function paint() {
  const main = document.getElementById('main');
  main.classList.toggle('is-picking', picked.size > 0);
  for (const el of main.querySelectorAll('[data-repo]')) {
    const yes = picked.has(el.dataset.repo);
    el.classList.toggle('is-picked', yes);
    const box = el.querySelector('.pick');
    if (box) box.checked = yes;
  }
  on.change();
}

/** Picks a design or lets it go; with `range`, picks everything from the last one to it. */
export function pick(d, { range = false } = {}) {
  const from = range && last ? shown.findIndex((x) => x.repo === last) : -1;
  const to = shown.findIndex((x) => x.repo === d.repo);
  if (from >= 0 && to >= 0 && from !== to) {
    for (const x of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) picked.add(x.repo);
  } else if (picked.has(d.repo)) picked.delete(d.repo);
  else picked.add(d.repo);
  last = d.repo;
  paint();
}

export function pickAll() {
  for (const d of shown) picked.add(d.repo);
  paint();
}

export function unpick() {
  picked.clear();
  last = null;
  paint();
}

/** A click on a design picks it when a modifier is down or others are picked. Returns whether it did. */
export function pickClick(e, d) {
  if (!(e.metaKey || e.ctrlKey || e.shiftKey || picked.size)) return false;
  e.preventDefault();
  pick(d, { range: e.shiftKey });
  return true;
}

/** The box in the corner of a design. */
export const pickBox = (d) =>
  h('input.pick', {
    type: 'checkbox',
    checked: picked.has(d.repo),
    'aria-label': `Select ${d.name}`,
    title: 'Select  ⇧-click for a range',
    onclick: (e) => (e.stopPropagation(), pick(d, { range: e.shiftKey })),
    // Enter on the box must not open the design around it.
    onkeydown: (e) => e.key === 'Enter' && e.stopPropagation(),
  });

/** `change` runs after every pick; `remove` is Delete or Backspace with designs picked. */
export function initPick({ change, remove }) {
  Object.assign(on, { change, remove });
  addEventListener('keydown', (e) => {
    const t = e.target;
    if ((isTyping(t) && t.type !== 'checkbox') || document.querySelector('.scrim, .menu')) return;
    if (e.key === 'Escape' && picked.size) unpick();
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && !e.shiftKey && !e.altKey && shown.length) pickAll();
    else if ((e.key === 'Backspace' || e.key === 'Delete') && picked.size) on.remove();
    else return;
    e.preventDefault();
  });
}
