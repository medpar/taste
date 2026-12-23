import { dialog, h } from '../dom.js';

/** The keyboard shortcuts, in one sheet: press ? on the canvas, or choose it from the project menu. */

const GROUPS = [
  [
    'Tools',
    [
      ['Move', 'V'],
      ['Hand', 'H', 'or hold Space'],
      ['Screen', 'F'],
      ['Rectangle, ellipse, line', 'R O L', '⇧ keeps it square, or a line straight'],
      ['Text', 'T'],
      ['Comment', 'C'],
      ['Note', 'N'],
      ['Zoom', 'Z', 'click in, ⌥-click out, or drag over an area'],
      ['Capture an area', '⇧C', 'copies it as a picture'],
    ],
  ],
  [
    'Your agent',
    [
      ['Ask your agent', 'A', 'about what is selected; / finds a recipe'],
      ['Quick actions', '⌘K', 'every command, screen and recipe by name'],
    ],
  ],
  [
    'View',
    [
      ['Fit everything', '⇧1'],
      ['Fit the selection', '⇧2'],
      ['Actual size', '⌘0'],
      ['Zoom in, out', '⌘+ ⌘−'],
      ['Preview a screen', 'P', 'as in a browser: links and buttons work; ⌘[ ⌘] back and forward, 1–5 sizes, H what can be clicked'],
      ['Next tab, previous tab', '⌃Tab ⌃⇧Tab', 'in the Mac app'],
      ['Close the tab', '⌘W', 'in the Mac app'],
      ['Left panel, right panel', '⌘\\ ⇧⌘\\'],
      ['Hide the interface', '⌘.'],
      ['Every width', 'W', 'the screen at phone, tablet and desktop width'],
      ['Minimap', 'M'],
      ['Layout grid', '⌃G'],
      ['Design, components, tokens', '⌥1 ⌥2 ⌥3'],
      ['Inspect', 'I'],
    ],
  ],
  [
    'Screens and items',
    [
      ['Next screen, previous screen', '↓ ↑', 'after a click in the left panel, or with nothing selected; ⇧ selects several, → shows layers, ← goes to the pages'],
      ['Duplicate, copy, cut, paste', '⌘D ⌘C ⌘X ⌘V'],
      ['Delete', '⌫'],
      ['Nudge', '← → ↑ ↓', 'what is selected on the canvas; ⇧ for 10 px'],
      ['Align left, centre, right', '⌥A ⌥H ⌥D'],
      ['Align top, middle, bottom', '⌥W ⌥V ⌥S'],
      ['Distribute across, down', '⌃⌥H ⌃⌥V'],
      ['Front, back', '] ['],
      ['Lock, unlock', '⇧⌘L', 'a locked screen does not move or change; ⇧⌥⌘L unlocks all'],
      ['Copy a screenshot', '⇧⌘C', 'of the screens or the element selected'],
      ['Export PNGs', '⇧⌘E'],
      ['Select all', '⌘A'],
    ],
  ],
  [
    'Elements in a screen',
    [
      ['Pick an element', 'Click', 'its outermost box; at the depth you are working at after that'],
      ['Pick the innermost element', '⌘Click'],
      ['Pick several', '⇧Click', 'or ⌘-drag a box inside the screen'],
      ['Go one level in', 'Double-click', 'on text: edit it'],
      ['Move the screen', 'Drag its name', 'or drag inside it while it is selected'],
      ['Move an element', 'Drag', 'in a flow: to a new place; absolute: anywhere; ⇧ keeps it straight, ⌥ leaves a copy'],
      ['Resize an element', 'Drag a corner', '⇧ keeps its proportions'],
      ['Into the selected screen', '↵'],
      ['Next, previous', 'Tab ⇧Tab'],
      ['Into it, or edit its text', '↵'],
      ['Out to its parent', '⇧↵ Esc'],
      ['Deselect', '⇧Esc'],
      ['Select its siblings', '⌘A'],
      ['Move among its siblings', '↑ ↓', 'an absolute one moves by 1 px, ⇧ 10'],
      ['Forward, backward', '⌘] ⌘['],
      ['Front, back', '] ['],
      ['Align, distribute', '⌥A ⌥H ⌥D ⌥W ⌥V ⌥S', '⌃⌥H ⌃⌥V distribute three or more'],
      ['Group, ungroup', '⌥⌘G ⇧⌘G'],
      ['Wrap in flex, remove flex', '⇧A ⌥⇧A'],
      ['Lock, hide', '⇧⌘L ⇧⌘H', 'a locked element is passed over by clicks'],
      ['Copy, paste styles', '⌥⌘C ⌥⌘V'],
      ['Opacity', '1 … 9 0', '1 is 10%, 0 is 100%'],
      ['Shader fill', 'S'],
      ['Measure to another element', '⌥', 'hold and point'],
      ['Absolute position, clip content', '⌥P ⌥C'],
      ['Copy, cut, duplicate', '⌘C ⌘X ⌘D', 'as HTML; pastes into any draft'],
      ['Select all like it', '⌥⌘A'],
    ],
  ],
  [
    'Comments and versions',
    [
      ['Review what your agent changed', '⇧R'],
      ['Next, previous comment', '↓ ↑ J K', 'with a comment open, or in the Comments tab'],
      ['First, last comment', 'Home End'],
      ['Reply, reopen with a note', '↵ R'],
      ['Close and go to the next', 'E'],
      ['Before and after', 'B', 'once your agent changed it'],
      ['Find in comments', '/'],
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
