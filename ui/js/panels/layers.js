import { h } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, on } from '../store.js';
import { pickLayer } from '../canvas/edit.js';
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
  if (picked != null) reveal(it.id, t.nodes, picked);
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
          class: `is-${n.k}${picked === n.i ? ' is-picked' : ''}`,
          style: { paddingLeft: `${22 + n.d * 14}px` },
          title: n.t || n.n,
          onclick: () => pickLayer(it.id, n.i),
          onpointerenter: () => setHover({ item: it.id, rect: n.r }),
          onpointerleave: () => setHover(null),
        },
        hasKids(k)
          ? h('button.twisty', { class: isOpen(k, n) ? 'is-open' : '', 'aria-label': isOpen(k, n) ? 'Collapse' : 'Expand', 'aria-expanded': String(isOpen(k, n)), onclick: (e) => (e.stopPropagation(), toggle(k)) }, icon('chevron', 12))
          : h('span.twisty'),
        h('span.layer-icon', {}, icon(KIND_ICON[n.k] || (n.f === 'row' ? 'columns' : n.f === 'col' ? 'rows' : 'block'), 14)),
        h('span.layer-name', {}, n.k === 'text' && n.t ? n.t : n.n),
        n.k === 'text' && n.t ? h('span.layer-kind', {}, n.n) : null,
      ),
    ),
    t.truncated ? h('div.layers-empty', {}, 'Showing the first 1,500 layers.') : null,
  );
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
