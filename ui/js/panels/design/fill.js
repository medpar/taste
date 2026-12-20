import { h } from '../../dom.js';
import { setAttrs, setStyle, setStyles } from '../../canvas/edit.js';
import { check, clear, colorRow, field, hex, iconButton, section, select } from './fields.js';
import { convert, gradientEditor, layerCss, parseLayer, splitTop } from './gradient.js';
import { shaderAttrs, shaderRow } from './shader.js';

/**
 * Fill, as Paper and Figma show it: a list of fills, top first. A shader
 * fill (if any) paints over the others, behind the element's content; then
 * the layers of `background-image` (solid, linear, radial and conic
 * gradients, images and noise); then the background colour. Each fill
 * changes type in place, keeping its colours. Text can be clipped to the
 * fill, for gradient text.
 */

const TYPES = [
  ['solid', 'Solid'],
  ['linear', 'Linear'],
  ['radial', 'Radial'],
  ['conic', 'Conic'],
  ['image', 'Image'],
  ['noise', 'Noise'],
];
const FITS = [
  ['cover', 'Fill'],
  ['contain', 'Fit'],
  ['tile', 'Tile'],
];

/** Writes the layers in a single IPC, with the sizes and repeats images and noise need. */
function writeLayers(next) {
  const sized = next.some((l) => l.type === 'image' || l.type === 'noise');
  setStyles({
    'background-image': next.length ? next.map(layerCss).join(', ') : null,
    'background-size': sized ? next.map((l) => (l.type === 'image' ? (l.fit === 'tile' ? 'auto' : l.fit) : l.type === 'noise' ? '200px 200px' : 'auto')).join(', ') : null,
    'background-repeat': sized ? next.map((l) => (l.type === 'image' && l.fit !== 'tile' ? 'no-repeat' : 'repeat')).join(', ') : null,
    'background-position': sized ? next.map((l) => (l.type === 'image' ? 'center' : '0% 0%')).join(', ') : null,
  });
}

const chip = (l) => h('span.fl-chip', { style: { background: l.type === 'image' ? `center / cover no-repeat ${layerCss(l)}` : `${layerCss(l)}, var(--chrome-2)` } });

function layerRow(l, i, layers) {
  const replace = (nl) => writeLayers(layers.map((x, j) => (j === i ? nl : x)));
  const remove = () => writeLayers(layers.filter((_, j) => j !== i));
  const head = h(
    'div.fl-head',
    {},
    chip(l),
    l.type === 'raw' ? h('span.fl-raw', { title: l.css }, l.css) : select(`fill-type-${i}`, TYPES, l.type, (v) => replace(convert(l, v)), { aria: 'Fill type' }),
    i > 0 ? iconButton('arrow-up', 'Move up', () => writeLayers(layers.map((x, j) => (j === i - 1 ? l : j === i ? layers[i - 1] : x)))) : null,
    iconButton('minus', 'Remove this fill', remove),
  );
  let body = null;
  if (l.type === 'solid') body = colorRow(`fill-${i}`, l.color, null, { apply: (v) => replace({ ...l, color: v }) });
  else if (l.type === 'linear' || l.type === 'radial' || l.type === 'conic') body = gradientEditor(l, i, replace);
  else if (l.type === 'image')
    body = h(
      'div.dp-rows',
      {},
      field(`fill-url-${i}`, { value: l.url, unit: '', wide: true, list: null, aria: 'Image address', title: 'An image address, or a path from the screen file', apply: (v) => replace({ ...l, url: v }) }),
      select(`fill-fit-${i}`, FITS, l.fit, (v) => replace({ ...l, fit: v }), { aria: 'Image fit' }),
    );
  else if (l.type === 'noise')
    body = h(
      'div.dp-grid',
      {},
      field(`noise-amount-${i}`, { value: String(l.amount), tag: '%', unit: '', list: null, aria: 'Grain amount', apply: (v) => replace({ ...l, amount: Math.max(1, Math.min(100, parseFloat(v) || 25)) }) }),
      field(`noise-size-${i}`, { value: String(l.freq), tag: 'Fine', unit: '', list: null, aria: 'Grain fineness', apply: (v) => replace({ ...l, freq: Math.max(0.05, Math.min(4, parseFloat(v) || 0.8)) }) }),
    );
  return h('div.fl', {}, head, body);
}

/** The background colour, as the bottom fill: Solid, or turned into a gradient. */
function colorFill(st, own, layers) {
  const c = st['background-color'];
  const toType = (v) => {
    if (v === 'solid') return;
    // A colour from a class stays under the gradient unless it is cleared here.
    const mine = own.has('background-color') || own.has('background');
    setStyle('background', null);
    setStyle('background-color', mine ? null : 'transparent');
    writeLayers([...layers, convert({ type: 'solid', color: hex(c) }, v)]);
  };
  return h(
    'div.fl',
    {},
    h('div.fl-head', {}, h('span.fl-chip', { style: { background: c } }), select('fill-type-color', TYPES.filter(([t]) => t !== 'image' && t !== 'noise'), 'solid', toType, { aria: 'Fill type' }), iconButton('minus', 'Remove this fill', () => (setStyle('background-color', null), setStyle('background', null)))),
    colorRow('background-color', c, own.get('background-color') || own.get('background')),
  );
}

export function fillSection(st, own, el, { textual } = {}) {
  const layers = splitTop(st['background-image'] === 'none' ? '' : st['background-image']).map(parseLayer);
  const sizes = splitTop(st['background-size'] || '');
  const repeats = splitTop(st['background-repeat'] || '');
  layers.forEach((l, i) => {
    if (l.type === 'image') l.fit = /contain/.test(sizes[i] || '') ? 'contain' : /cover/.test(sizes[i] || '') ? 'cover' : /^repeat/.test(repeats[i] || '') ? 'tile' : 'cover';
  });
  const color = !clear(st['background-color']);
  const shader = el.node?.shader;
  const rows = [shader ? shaderRow(shader) : null, ...layers.map((l, i) => layerRow(l, i, layers)), color ? colorFill(st, own, layers) : null].filter(Boolean);
  // A new fill: a colour when there is none, else a gentle sheen on top that can become any gradient.
  const add = () => (color || layers.length ? writeLayers([{ type: 'linear', angle: 180, repeating: false, shape: 'circle', at: 'center', stops: [{ color: 'rgba(255, 255, 255, 0.5)', pos: 0 }, { color: 'rgba(255, 255, 255, 0)', pos: 100 }] }, ...layers]) : setStyle('background-color', '#d9d9d9'));
  const clipped = st['background-clip'] === 'text';
  const clip = (on) =>
    setStyles({
      'background-clip': on ? 'text' : null,
      '-webkit-background-clip': on ? 'text' : null,
      '-webkit-text-fill-color': on ? 'transparent' : null,
    });
  const body = rows.length || textual ? h('div.dp-rows', {}, ...rows, textual && (layers.length || clipped) ? check('Clip to text', clipped, clip) : null) : null;
  return section('Fill', rows.length ? body : null, {
    add,
    tools: [shader ? null : iconButton('sparkles', 'Add a shader fill: a moving gradient, waves, grain…', () => setAttrs(shaderAttrs()))],
  });
}
