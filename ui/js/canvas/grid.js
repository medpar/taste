import { dialog, h } from '../dom.js';
import { S, emit, on } from '../store.js';
import { stageEl } from './stage.js';

/** The layout grid, ⌃G: columns over every screen, to line things up by. It is a guide of the canvas and never part of a design. */

const START = { on: false, columns: 12, gutter: 24, margin: 32 };
let grid = { ...START };
const key = () => `taste.grid.${S.project?.root}`;

function apply() {
  const s = stageEl();
  s.classList.toggle('has-grid', grid.on);
  s.style.setProperty('--gc', grid.columns);
  s.style.setProperty('--gg', `${grid.gutter}px`);
  s.style.setProperty('--gm', `${grid.margin}px`);
}

function set(next) {
  grid = { ...grid, ...next };
  apply();
  try {
    localStorage.setItem(key(), JSON.stringify(grid));
  } catch {}
  emit('grid');
}

export const gridOn = () => grid.on;
export const toggleGrid = () => set({ on: !grid.on });

export function gridDialog() {
  const number = (label, prop, min, max) => {
    const input = h('input.input', { type: 'number', min, max, value: grid[prop], 'aria-label': label });
    input.addEventListener('input', () => {
      const n = Math.round(+input.value);
      if (Number.isFinite(n) && n >= min && n <= max) set({ [prop]: n, on: true });
    });
    return h('label.grid-row', {}, h('span', {}, label), input);
  };
  const d = dialog('Layout grid', h('p', {}, 'Columns drawn over every screen on this computer. They are not part of the design.'), number('Columns', 'columns', 1, 24), number('Gutter', 'gutter', 0, 200), number('Margin', 'margin', 0, 400), h('div.dialog-actions', {}, h('button.btn', { onclick: () => (set({ on: false }), d.close()) }, 'Hide the grid'), h('button.btn.btn-solid', { onclick: () => d.close() }, 'Done')));
  set({ on: true });
}

export function initGrid() {
  let loaded = null;
  on('state', () => {
    if (loaded === S.project?.root) return;
    loaded = S.project?.root;
    try {
      grid = { ...START, ...JSON.parse(localStorage.getItem(key())) };
    } catch {}
    apply();
  });
}
