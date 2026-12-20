import { h } from '../../dom.js';
import { S } from '../../store.js';
import { setAttrs } from '../../canvas/edit.js';
import { field, hex, iconButton, select } from './fields.js';

/**
 * A shader fill, as the Fill section shows it: which shader, its colours,
 * and speed, scale and amount. The settings are data attributes on the
 * element, drawn by the frame's shader runtime (ui/js/frame/shaders.js).
 */

export const SHADERS = [
  ['mesh-gradient', 'Mesh gradient'],
  ['grain-gradient', 'Grain gradient'],
  ['aurora', 'Aurora'],
  ['waves', 'Waves'],
  ['swirl', 'Swirl'],
  ['dot-grid', 'Dot grid'],
  ['dithering', 'Dithering'],
];

/** Colours each shader starts with: blue family, as calm as a background should be. */
const START = {
  'mesh-gradient': ['#0b1e3f', '#1d4ed8', '#60a5fa', '#c7d2fe'],
  'grain-gradient': ['#0f172a', '#2563eb', '#93c5fd'],
  aurora: ['#020617', '#22d3ee', '#6366f1', '#a5b4fc'],
  waves: ['#1e3a8a', '#3b82f6', '#bfdbfe'],
  swirl: ['#0b1e3f', '#3b82f6', '#e0e7ff'],
  'dot-grid': ['#0b1220', '#3b82f6', '#a5b4fc'],
  dithering: ['#0b1220', '#60a5fa'],
};

/** The attributes that make an element a shader fill. */
export const shaderAttrs = (name = 'mesh-gradient') => ({ 'data-shader': name, 'data-colors': START[name].join(','), 'data-speed': '0.3', 'data-scale': '1', 'data-amount': '0.5' });
const NONE = { 'data-shader': null, 'data-colors': null, 'data-speed': null, 'data-scale': null, 'data-amount': null, 'data-seed': null };

/** A slider with its number, for speed, scale and amount. */
function slider(label, key, value, { min, max, step }) {
  const range = h('input.dp-range', { type: 'range', min, max, step, value, 'aria-label': label });
  const num = field(key, { value: String(value), tag: label, unit: '', list: null, aria: label, apply: (v) => setAttrs({ [key]: String(parseFloat(v) || 0) }) });
  let raf = 0;
  const stopHold = () => (S.holding = false);
  range.addEventListener('pointerdown', () => (S.holding = true));
  range.addEventListener('pointerup', stopHold);
  range.addEventListener('pointercancel', stopHold);
  range.addEventListener('change', stopHold);
  range.addEventListener('input', () => {
    num.querySelector('input').value = range.value;
    if (!raf) raf = requestAnimationFrame(() => ((raf = 0), setAttrs({ [key]: range.value })));
  });
  return h('div.fl-slider', {}, num, range);
}

export function shaderRow(sh) {
  const colors = sh.colors.length ? sh.colors : START[sh.name] || START['mesh-gradient'];
  const setColors = (list) => setAttrs({ 'data-colors': list.join(',') });
  const swatches = colors.map((c, i) => {
    const pick = h('input.dp-swatch', { type: 'color', value: hex(c), 'aria-label': `Shader colour ${i + 1}`, title: 'Change this colour. Right-click removes it.' });
    pick.addEventListener('input', () => setColors(colors.map((x, j) => (j === i ? pick.value : x))));
    pick.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (colors.length > 2) setColors(colors.filter((_, j) => j !== i));
    });
    return pick;
  });
  return h(
    'div.fl',
    {},
    h(
      'div.fl-head',
      {},
      h('span.fl-chip.is-shader', { title: 'Shader' }),
      select('shader-name', SHADERS, sh.name, (v) => setAttrs({ 'data-shader': v }), { aria: 'Shader' }),
      iconButton('minus', 'Remove the shader', () => setAttrs(NONE)),
    ),
    h('div.fl-swatches', {}, ...swatches, colors.length < 6 ? iconButton('plus', 'Add a colour', () => setColors([...colors, colors[colors.length - 1]])) : null),
    slider('Speed', 'data-speed', parseFloat(sh.speed ?? 0.3), { min: 0, max: 2, step: 0.05 }),
    slider('Scale', 'data-scale', parseFloat(sh.scale ?? 1), { min: 0.25, max: 4, step: 0.05 }),
    slider('Amount', 'data-amount', parseFloat(sh.amount ?? 0.5), { min: 0, max: 1, step: 0.05 }),
    h('p.st-note', {}, 'It holds still on the canvas. Preview the screen (P) to see it move.'),
  );
}
