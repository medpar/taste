import { dialog, h } from '../dom.js';

/** The keyboard shortcuts, in one sheet: press ? on the canvas, or choose it from the project menu. */

const GROUPS = [
  [
    'Tools',
    [
      ['Move', 'V'],
      ['Hand', 'H', 'or hold Space'],
      ['Screen', 'F'],
      ['Rectangle', 'R'],
      ['Text', 'T'],
      ['Comment', 'C'],
      ['Note', 'N'],
    ],
  ],
  [
    'View',
    [
      ['Fit everything', '⇧1'],
      ['Fit the selection', '⇧2'],
      ['Actual size', '⌘0'],
      ['Zoom in, out', '⌘+ ⌘−'],
      ['Preview a screen', 'P', 'scroll and click through it; ← → the next, ⇧1 fit, ⌘0 100%'],
      ['Next tab, previous tab', '⌃Tab ⌃⇧Tab', 'in the Mac app'],
      ['Close the tab', '⌘W', 'in the Mac app'],
      ['Left panel, right panel', '⌘\\ ⇧⌘\\'],
      ['Hide the interface', '⌘.'],
      ['Design, components, tokens', '⌥1 ⌥2 ⌥3'],
      ['Inspect', 'I'],
    ],
  ],
  [
    'Screens and items',
    [
      ['Duplicate, copy, cut, paste', '⌘D ⌘C ⌘X ⌘V'],
      ['Delete', '⌫'],
      ['Nudge', '← → ↑ ↓', '⇧ for 10 px'],
      ['Align left, centre, right', '⌥A ⌥H ⌥D'],
      ['Align top, middle, bottom', '⌥W ⌥V ⌥S'],
      ['Distribute across, down', '⌃⌥H ⌃⌥V'],
      ['Front, back', '] ['],
      ['Copy as PNG', '⇧⌘C'],
      ['Export PNGs', '⇧⌘E'],
      ['Select all', '⌘A'],
    ],
  ],
  [
    'Elements in a screen',
    [
      ['Pick an element', 'Click', 'a selected screen, or double-click'],
      ['Into the selected screen', '↵'],
      ['Next, previous', 'Tab ⇧Tab'],
      ['Into it, or edit its text', '↵'],
      ['Out to its parent', '⇧↵ Esc'],
      ['Move among its siblings', '↑ ↓'],
      ['Measure to another element', '⌥', 'hold and point'],
      ['Absolute position, clip content', '⌥P ⌥C'],
      ['Copy its HTML', '⌘C'],
    ],
  ],
  [
    'Comments and versions',
    [
      ['Review what your agent changed', '⇧R'],
      ['History of a screen', '⇧H'],
      ['Variations of a screen', '⇧V'],
      ['Sync live screens', '⇧S'],
      ['Stop following someone', 'Esc', 'in a shared project'],
      ['Undo, redo', '⌘Z ⇧⌘Z'],
      ['This sheet', '?'],
    ],
  ],
];

const keys = (s) => s.split(' ').map((k) => h('kbd', {}, k));

export function showShortcuts() {
  if (document.querySelector('.shortcuts')) return;
  dialog(
    'Keyboard shortcuts',
    h(
      'div.shortcuts',
      {},
      GROUPS.map(([title, rows]) =>
        h(
          'section',
          {},
          h('h3', {}, title),
          h(
            'dl',
            {},
            rows.map(([what, key, note]) => [h('dt', {}, what, note ? h('small', {}, note) : null), h('dd', {}, keys(key))]),
          ),
        ),
      ),
    ),
  ).el.classList.add('is-wide');
}
