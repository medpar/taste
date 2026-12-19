import { copy, h } from '../../dom.js';
import { alpha, hex, section } from './fields.js';

/**
 * The styles of an element the panel cannot edit (drawn by a kit component,
 * or in the running app), grouped as the design panel groups them. Values
 * every element has are left out, longhands give way to their shorthand,
 * colours show as swatches, and a click on a row copies it as CSS.
 */

const GROUPS = [
  ['Layout', ['display', 'position', 'top', 'left', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap', 'flex', 'width', 'height', 'padding', 'margin', 'overflow', 'rotate', 'transform']],
  ['Typography', ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-decoration-line', 'color']],
  ['Fill and border', ['background-color', 'background-image', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'outline', 'box-shadow']],
  ['Effects', ['opacity', 'mix-blend-mode', 'visibility', 'filter', 'backdrop-filter']],
];

/** Values that say nothing about this element: every element has them. */
const PLAIN = { position: 'static', 'flex-wrap': 'nowrap', flex: '0 1 auto', overflow: 'visible', opacity: '1', visibility: 'visible', margin: '0px', padding: '0px', gap: 'normal', 'font-style': 'normal', 'text-transform': 'none', 'text-decoration-line': 'none' };
function plain(k, v) {
  if (PLAIN[k] === v) return true;
  if (k === 'border-radius') return v === '0px';
  if (k === 'outline') return / none\b/.test(v) || /^0px\b/.test(v);
  if (k.startsWith('border')) return /^0px\b/.test(v);
  return false;
}

/** How children are laid out only matters to an element that lays them out. */
const FLEX_ONLY = new Set(['flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap']);
const lays = (st) => /flex|grid/.test(st.display || '');

const RGB = /rgba?\([^)]*\)/g;
/** 54.4375px reads as 54.4px. */
const tidy = (v) => v.replace(/(-?\d+\.\d{2,})px/g, (_, n) => `${Math.round(parseFloat(n) * 10) / 10}px`);
const colour = (v) => (alpha(v) < 100 ? `${hex(v)} ${alpha(v)}%` : hex(v));

function value(k, v) {
  if (k === 'font-family') return h('span', { title: v }, v.split(',')[0].replace(/["']/g, '').trim());
  const only = /^rgba?\([^)]*\)$/.test(v);
  if (only) return [h('i.cs-swatch', { style: { background: v } }), colour(v)];
  return tidy(v.replace(RGB, colour));
}

const row = (k, v) => h('button.cs-row', { title: `Copy  ${k}: ${v};`, onclick: () => copy(`${k}: ${v};`, 'CSS copied') }, h('span.cs-k', {}, k), h('span.cs-v', {}, value(k, v)));

/** `textual`: the element holds text, so its typography says something. */
export function computedSections(st, { textual = true } = {}) {
  return GROUPS.filter(([title]) => textual || title !== 'Typography').map(([title, keys]) => {
    const rows = keys
      .filter((k) => st[k] && !plain(k, st[k]))
      .filter((k) => lays(st) || !FLEX_ONLY.has(k))
      // A side of the border is left out when the border is the same all round.
      .filter((k) => !(k.startsWith('border-') && k !== 'border-radius' && st.border))
      .map((k) => row(k, st[k]));
    return rows.length ? section(title, h('div.cs-rows', {}, rows)) : null;
  });
}
