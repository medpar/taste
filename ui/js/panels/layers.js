import { h } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, item, on } from '../store.js';
import { asElement, pickLayer, setElements, write } from '../canvas/edit.js';
import * as frames from '../canvas/frames.js';
import { keepLive, setHover } from '../canvas/stage.js';

/**
 * The layers of the selected screen: its element tree, read from the live
 * document. Hovering a layer outlines it on the canvas; clicking one picks
 * it, as a click inside the screen would.
 */

const OPEN_DEPTH = 2; // levels shown open the first time
const trees = new Map(); // item id -> {nodes, truncated}
const shown = new Map(); // item id -> whether the person opened or closed its layers
const opened = new Map(); // item id -> Set of row positions the person opened or closed
let asking = null;

async function fetchTree(id) {
  if (asking === id) return;
  asking = id;
  keepLive(id);
  const t = await frames.tree(id);
  asking = null;
  if (t) {
    trees.set(id, t);
    emit('layers');
  }
}

on('frame-ready', (id) => {
  if (S.sel.length === 1 && S.sel[0] === id) fetchTree(id);
  else trees.delete(id);
});

/** Which rows are visible: a row shows when every ancestor is open. */
function visible(id, nodes) {
  const toggled = opened.get(id) || new Set();
  const isOpen = (k, n) => (n.d < OPEN_DEPTH) !== toggled.has(k);
  const out = [];
  const stack = [];
  nodes.forEach((n, k) => {
    while (stack.length && stack.at(-1).d >= n.d) stack.pop();
    if (stack.every((s) => s.open)) out.push([k, n]);
    stack.push({ d: n.d, open: isOpen(k, n) });
  });
  return { rows: out, isOpen };
}

/** Opens the ancestors of the picked element, so its row can be seen. */
function reveal(id, nodes, i) {
  const k = nodes.findIndex((n) => n.i === i);
  if (k < 0) return;
  const toggled = opened.get(id) || new Set();
  let d = nodes[k].d;
  for (let j = k - 1; j >= 0 && d > 0; j--) {
    if (nodes[j].d >= d) continue;
    d = nodes[j].d;
    const open = (d < OPEN_DEPTH) !== toggled.has(j);
    if (!open) toggled.has(j) ? toggled.delete(j) : toggled.add(j);
  }
  opened.set(id, toggled);
}

export function layersOf(it) {
  if (!it || !(it.kind === 'html' || it.kind === 'jsx' || it.kind === 'live')) return null;
  const t = trees.get(it.id);
  if (!t) {
    fetchTree(it.id);
    return h('div.layers-empty', {}, 'Reading layers…');
  }
  if (!t.nodes.length) return h('div.layers-empty', {}, 'This screen is empty.');
  const picked = S.element?.item === it.id ? S.element.i : null;
  const all = new Set(S.element?.item === it.id ? S.elements.map((e) => e.i) : []);
  if (picked != null) reveal(it.id, t.nodes, picked);
  // A layer inside a locked one is locked too: it shows dimmed, with its own lock only when set on it.
  const lockedDepth = [];
  const inLocked = new Map();
  t.nodes.forEach((n) => {
    while (lockedDepth.length && lockedDepth.at(-1) >= n.d) lockedDepth.pop();
    inLocked.set(n.i, lockedDepth.length > 0);
    if (n.l) lockedDepth.push(n.d);
  });
  const draft = it.kind === 'html' || it.kind === 'jsx';
  const { rows, isOpen } = visible(it.id, t.nodes);
  const hasKids = (k) => t.nodes[k + 1] && t.nodes[k + 1].d > t.nodes[k].d;
  const toggle = (k) => {
    const set = opened.get(it.id) || new Set();
    set.has(k) ? set.delete(k) : set.add(k);
    opened.set(it.id, set);
    emit('layers');
  };
  return h(
    'div.layers',
    { role: 'tree', 'aria-label': `Layers of ${it.title}` },
    rows.map(([k, n]) =>
      h(
        'div.layer',
        {
          role: 'treeitem',
          tabIndex: -1,
          class: `is-${n.k}${all.has(n.i) ? ' is-picked' : ''}${n.l ? ' is-locked' : ''}${inLocked.get(n.i) ? ' is-in-locked' : ''}${n.h ? ' is-hidden' : ''}`,
          style: { paddingLeft: `${22 + n.d * 14}px` },
          title: n.t || n.n,
          // Shift adds the layer to the picked ones, or takes it away.
          onclick: (e) => (e.shiftKey && all.size ? addLayer(it.id, n.i, all.has(n.i)) : pickLayer(it.id, n.i)),
          onpointerenter: () => setHover({ item: it.id, rect: n.r }),
          onpointerleave: () => setHover(null),
        },
        hasKids(k)
          ? h('button.twisty', { class: isOpen(k, n) ? 'is-open' : '', 'aria-label': isOpen(k, n) ? 'Collapse' : 'Expand', 'aria-expanded': String(isOpen(k, n)), onclick: (e) => (e.stopPropagation(), toggle(k)) }, icon('chevron', 12))
          : h('span.twisty'),
        h('span.layer-icon', {}, icon(KIND_ICON[n.k] || (n.f === 'row' ? 'columns' : n.f === 'col' ? 'rows' : 'block'), 14)),
        h('span.layer-name', {}, n.k === 'text' && n.t ? n.t : n.n),
        n.k === 'text' && n.t ? h('span.layer-kind', {}, n.n) : null,
        draft && n.s
          ? h(
              'span.layer-tools',
              {},
              h('button.layer-tool', { class: n.h ? 'is-on' : '', title: n.h ? 'Show  ⇧⌘H' : 'Hide  ⇧⌘H', 'aria-label': n.h ? 'Show' : 'Hide', onclick: (e) => (e.stopPropagation(), flip(it.id, n.i, 'hide', !n.h)) }, icon(n.h ? 'eye-off' : 'eye', 12)),
              h('button.layer-tool', { class: n.l ? 'is-on' : '', title: n.l ? 'Unlock  ⇧⌘L' : 'Lock  ⇧⌘L', 'aria-label': n.l ? 'Unlock' : 'Lock', onclick: (e) => (e.stopPropagation(), flip(it.id, n.i, 'lock', !n.l)) }, icon(n.l ? 'padlock' : 'lock-open', 12)),
            )
          : null,
      ),
    ),
    t.truncated ? h('div.layers-empty', {}, 'Showing the first 1,500 layers.') : null,
  );
}

/** Locks or hides one layer from its row, without picking it. */
async function flip(id, i, what, on) {
  const it = item(id);
  const r = await frames.pickNode(id, { i });
  if (!it || !r?.node) return;
  const edit = what === 'lock' ? { attrs: { 'data-locked': on ? 'true' : null }, tag: r.anchor.tag } : { style: { visibility: on ? 'hidden' : null }, tag: r.anchor.tag };
  await write(it, r.node, edit, `${on ? '' : 'un'}${what === 'lock' ? 'lock' : 'hide'}`.replace('unhide', 'show'));
}

/** Shift-click on a layer: adds it to the picked elements of the screen, or takes it away. */
async function addLayer(id, i, has) {
  if (has) return setElements(id, S.elements.filter((e) => e.i !== i));
  const r = await frames.pickNode(id, { i });
  if (r) setElements(id, [...S.elements, asElement(id, r)]);
}

/** The icon of a layer row: what it is, and for a box which way its children flow. */
const KIND_ICON = { text: 'text', image: 'image', component: 'component' };

export const forgetLayers = (id) => trees.delete(id);

/** Whether a screen's layers show under its row: as the person left them, else while it is the one selected. */
export const hasLayers = (it) => it.kind === 'html' || it.kind === 'jsx' || it.kind === 'live';
export const layersShown = (it) => hasLayers(it) && (shown.has(it.id) ? shown.get(it.id) : S.sel.length === 1 && S.sel[0] === it.id);
export function toggleLayers(it) {
  shown.set(it.id, !layersShown(it));
  emit('layers');
}
