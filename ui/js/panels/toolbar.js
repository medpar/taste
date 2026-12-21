import { api } from '../api.js';
import { attempt, h, menu, mount, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S, allItems, counts, emit, on, setTool } from '../store.js';
import { cam, zoomBy, zoomTo } from '../canvas/camera.js';
import { fitAll, fitSelection } from '../canvas/view.js';
import { gridDialog, gridOn, toggleGrid } from '../canvas/grid.js';
import { minimapOn, toggleMinimap } from '../canvas/minimap.js';
import { openPalette } from '../palette.js';
import { canPreview, previewSomething } from '../canvas/preview.js';
import { startReview } from './review.js';
import { showShortcuts } from './shortcuts.js';
import { goHome } from '../tabbar.js';
import { CLOUD, canEdit } from '../cloud.js';
import { avatars, shareButton } from '../collab/share.js';
import { openAsk } from '../agent/ask.js';

// Grouped as a design tool groups them: moving around, making things, talking about them.
const TOOLS = [
  ['select', 'Move', 'V'],
  ['hand', 'Hand', 'H'],
  '|',
  ['frame', 'Screen', 'F'],
  ['rect', 'Rectangle', 'R'],
  ['text', 'Text', 'T'],
  '|',
  ['comment', 'Comment', 'C'],
  ['note', 'Note', 'N'],
];

const SHAPES = [
  ['rect', 'Rectangle', 'R'],
  ['ellipse', 'Ellipse', 'O'],
  ['line', 'Line', 'L'],
];
let shape = 'rect'; // the shape its button draws: the last one used

let zoomLabel;
let lastZoomText = '';
let syncing = false;

export function toggleSide(which) {
  const app = document.getElementById('app');
  app.classList.toggle(`no-${which}`);
  try {
    localStorage.setItem(`taste.side.${which}`, app.classList.contains(`no-${which}`) ? '0' : '1');
  } catch {}
}

/** ⌘.: the canvas alone, without toolbar or panels. */
export function toggleUi() {
  const app = document.getElementById('app');
  app.classList.toggle('no-ui');
  if (app.classList.contains('no-ui')) toast('Press ⌘. to bring the interface back');
  emit('camera');
}

export async function sync() {
  if (syncing) return;
  if (!allItems().some((i) => i.kind === 'live')) return toast('No live screens yet. Add one with: taste add /route');
  syncing = true;
  render();
  const r = await attempt(() => api('POST', '/api/sync', {}));
  syncing = false;
  render();
  if (!r) return;
  const changed = r.results.filter((x) => x.status === 'changed').length;
  const failed = r.results.filter((x) => x.status === 'error');
  if (failed.length) toast(`${failed.length} of ${r.results.length} screens could not be captured: ${failed[0].error}`, { error: true });
  else toast(changed ? `${changed} of ${r.results.length} screens changed` : `${r.results.length} screens are up to date`);
}

function zoomMenu(e) {
  menu(e.currentTarget, [
    { label: 'Zoom in', kbd: '⌘+', run: () => zoomBy(1.25) },
    { label: 'Zoom out', kbd: '⌘−', run: () => zoomBy(0.8) },
    { label: 'Actual size', kbd: '⌘0', run: () => zoomTo(1) },
    '-',
    { label: 'Fit everything', kbd: '⇧1', run: fitAll },
    { label: 'Fit selection', kbd: '⇧2', run: fitSelection },
    '-',
    { label: 'Minimap', kbd: 'M', checked: minimapOn(), run: () => toggleMinimap() },
    { label: 'Layout grid', kbd: '⌃G', checked: gridOn(), run: toggleGrid },
    { label: 'Layout grid settings…', run: gridDialog },
  ]);
}

const native = () => document.documentElement.classList.contains('native') && window.webkit?.messageHandlers?.taste;

function projectMenu(e) {
  menu(e.currentTarget, [
    ...(CLOUD
      ? [{ label: `Shared by ${CLOUD.owner || 'its owner'}`, disabled: true }]
      : [
          { label: 'Your designs', kbd: native() ? '⇧⌘H' : '', run: goHome },
          { label: native() || navigator.platform.startsWith('Mac') ? 'Show in Finder' : 'Show folder', run: () => attempt(() => api('POST', '/api/reveal', {})) },
        ]),
    '-',
    { label: 'Quick actions', kbd: '⌘K', run: openPalette },
    { label: 'Keyboard shortcuts', kbd: '?', run: showShortcuts },
    { label: 'Documentation', run: () => open('https://medpar.github.io/taste/docs', '_blank', 'noopener') },
  ]);
}

const tool = ([id, name, key]) => h('button', { title: `${name}  ${key}`, 'aria-label': name, 'aria-pressed': String(S.tool === id), onclick: () => setTool(id) }, icon(id));

/** The shapes share one button; the arrow beside it has the others. */
function shapeTool() {
  if (SHAPES.some(([id]) => id === S.tool)) shape = S.tool;
  const pick = (e) => menu(e.currentTarget, SHAPES.map(([id, name, key]) => ({ label: name, kbd: key, checked: id === shape, run: () => setTool(id) })));
  return [tool(SHAPES.find(([id]) => id === shape)), h('button.seg-more', { title: 'More shapes', 'aria-label': 'More shapes', 'aria-haspopup': 'menu', onclick: pick }, icon('down', 10))];
}

function render() {
  const bar = document.getElementById('bar');
  const app = document.getElementById('app');
  const k = counts();
  const zoomText = `${Math.round(cam.z * 100)}%`;
  lastZoomText = zoomText;
  zoomLabel = h('button.btn.zoom', { onclick: zoomMenu, title: 'Zoom', 'aria-haspopup': 'menu' }, zoomText);
  mount(
    bar,
    h(
      'div.bar-start',
      {},
      h('button.icon-btn', { title: 'Pages  ⌘\\', 'aria-label': 'Toggle pages', 'aria-pressed': String(!app.classList.contains('no-left')), onclick: () => (toggleSide('left'), render()) }, icon('left')),
      h('button.bar-title', { title: 'Project', 'aria-haspopup': 'menu', onclick: projectMenu }, h('b', {}, S.project?.name || 'Taste'), icon('down', 12)),
    ),
    h(
      'div.seg.seg-icons',
      { role: 'toolbar', 'aria-label': 'Tools' },
      TOOLS.filter((t) => canEdit() || t === '|' || ['select', 'hand', 'comment'].includes(t[0])).filter((t, i, a) => t !== '|' || (i > 0 && a[i - 1] !== '|' && i < a.length - 1)).map((t) => (t === '|' ? h('span.seg-sep', { 'aria-hidden': 'true' }) : t[0] === 'rect' ? shapeTool() : tool(t))),
      CLOUD ? null : [h('span.seg-sep', { 'aria-hidden': 'true' }), h('button', { title: 'Ask your agent  A', 'aria-label': 'Ask your agent', onclick: () => openAsk() }, icon('agent'))],
    ),
    h(
      'div.bar-end',
      {},
      avatars(),
      shareButton(),
      CLOUD ? null : h('button.btn', { onclick: sync, disabled: syncing, 'aria-label': syncing ? 'Syncing' : 'Sync', title: 'Capture the live screens again and flag what changed' }, icon('sync'), h('span.btn-label', {}, syncing ? 'Syncing' : 'Sync')),
      h('button.btn', { onclick: previewSomething, disabled: !canPreview(), 'aria-label': 'Preview', title: canPreview() ? 'Preview the selected screen as in a browser: links and buttons go between screens  P' : 'No screen on this page to preview' }, icon('play', 12), h('span.btn-label', {}, 'Preview')),
      h('button.btn', { onclick: () => startReview(), title: 'Go through the comments your agent addressed  ⇧R' }, 'Review', k.addressed ? h('span.mark-count', {}, String(k.addressed)) : null),
      zoomLabel,
      h('button.icon-btn', { title: 'Panel  ⇧⌘\\', 'aria-label': 'Toggle panel', 'aria-pressed': String(!app.classList.contains('no-right')), onclick: () => (toggleSide('right'), render()) }, icon('right')),
    ),
  );
}

let barScheduled = false;
function scheduleRender() {
  if (barScheduled) return;
  barScheduled = true;
  queueMicrotask(() => {
    barScheduled = false;
    render();
  });
}

export function initToolbar() {
  const app = document.getElementById('app');
  for (const which of ['left', 'right']) {
    let saved = null;
    try {
      saved = localStorage.getItem(`taste.side.${which}`);
    } catch {}
    if (saved === '0' || (saved === null && innerWidth < 900)) app.classList.add(`no-${which}`);
  }
  on('state page tool panel review peers share working preview', scheduleRender);
  on('camera', () => {
    if (!zoomLabel) return;
    const text = `${Math.round(cam.z * 100)}%`;
    if (text !== lastZoomText) {
      lastZoomText = text;
      zoomLabel.textContent = text;
    }
  });
  render();
}
