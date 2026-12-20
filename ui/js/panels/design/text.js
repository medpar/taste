import { copy, h } from '../../dom.js';
import { exportItems } from '../../canvas/exporting.js';
import { icon } from '../../icons.js';
import { setStyle } from '../../canvas/edit.js';
import * as frames from '../../canvas/frames.js';
import { colorRow, field, hex, section, select } from './fields.js';

/** Typography, the colours used inside the element, and its export. */

const WEIGHTS = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
/** The named weights, plus the element's own when a variable font sets one in between. */
const weights = (now) => [...new Set([...Object.keys(WEIGHTS), now])].sort((a, b) => a - b).map((w) => [w, WEIGHTS[w] ? `${WEIGHTS[w]} ${w}` : w]);

export function typographySection(st, own) {
  const align = (st['text-align'] || 'left').replace('start', 'left').replace('end', 'right');
  const family = (st['font-family'] || '').split(',')[0].replace(/["']/g, '').trim();
  const deco = st['text-decoration-line'] || 'none';
  const toggle = (prop, on, value) => setStyle(prop, on ? null : value);
  return section(
    'Typography',
    h(
      'div.dp-rows',
      {},
      field('font-family', { value: family, own: own.get('font-family'), unit: '', wide: true, aria: 'Font family' }),
      h('div.dp-grid', {}, select('font-weight', weights(String(st['font-weight'] || '400')), String(st['font-weight'] || '400'), undefined, { aria: 'Weight' }), field('font-size', { value: st['font-size'], own: own.get('font-size'), tag: 'Size', min: 1 })),
      h('div.dp-grid', {}, field('line-height', { value: st['line-height'], own: own.get('line-height'), tag: 'Line' }), field('letter-spacing', { value: st['letter-spacing'] === 'normal' ? '0px' : st['letter-spacing'], own: own.get('letter-spacing'), tag: 'Track' })),
      h(
        'div.dp-textrow',
        {},
        h(
          'div.seg.dp-seg',
          { role: 'group', 'aria-label': 'Text align' },
          [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Justify']].map(([a, label]) => h('button', { 'aria-pressed': String(align === a), title: `Align ${label.toLowerCase()}`, 'aria-label': `Align ${label.toLowerCase()}`, onclick: () => setStyle('text-align', a) }, icon(`text-${a}`, 14))),
        ),
        h(
          'div.seg.dp-seg',
          { role: 'group', 'aria-label': 'Decoration' },
          h('button', { 'aria-pressed': String(/italic/.test(st['font-style'] || '')), title: 'Italic', 'aria-label': 'Italic', onclick: () => toggle('font-style', /italic/.test(st['font-style'] || ''), 'italic') }, h('i', {}, 'I')),
          h('button', { 'aria-pressed': String(/underline/.test(deco)), title: 'Underline', 'aria-label': 'Underline', onclick: () => toggle('text-decoration', /underline/.test(deco), 'underline') }, h('u', {}, 'U')),
          h('button', { 'aria-pressed': String(st['text-transform'] === 'uppercase'), title: 'Uppercase', 'aria-label': 'Uppercase', onclick: () => toggle('text-transform', st['text-transform'] === 'uppercase', 'uppercase') }, 'Aa'),
        ),
      ),
      colorRow('color', st.color, own.get('color')),
    ),
  );
}

/** A stroke around the letters (-webkit-text-stroke), as Paper's Text stroke panel. */
export function textStrokeSection(st, own) {
  const width = parseFloat(st['-webkit-text-stroke-width']) || 0;
  if (!width) return section('Text stroke', null, { add: () => setStyle('-webkit-text-stroke', '1px #000000') });
  const color = st['-webkit-text-stroke-color'] || '#000000';
  const set = (w, c) => setStyle('-webkit-text-stroke', `${w} ${c}`);
  return section(
    'Text stroke',
    h('div.dp-rows', {}, field('-webkit-text-stroke-width', { value: `${width}px`, ic: 'weight', min: 0, aria: 'Stroke width', apply: (v) => set(v || '0px', hex(color)) }), colorRow('-webkit-text-stroke-color', color, null, { apply: (v) => set(`${width}px`, v), remove: () => setStyle('-webkit-text-stroke', null) })),
  );
}

/**
 * The colours used inside the element, with the token that holds each one.
 * The name copies the token (or the value); the count outlines where the
 * colour is used.
 */
export function selectionColors(it, el, colors) {
  const list = h('div.dp-colors', {}, h('span.dp-muted', {}, 'Reading colours'));
  const row = (c) =>
    h(
      'div.dp-colorrow',
      {},
      h('span.dp-chip', { style: { background: c.value } }),
      h('button.dp-cname', { class: c.tokens[0] ? 'is-token' : 'is-raw', title: c.tokens.length ? `Copy var(${c.tokens[0]})` : 'Copy', onclick: () => copy(c.tokens[0] ? `var(${c.tokens[0]})` : hex(c.value), 'Copied') }, c.tokens[0] ? c.tokens[0].slice(2) : hex(c.value)),
      h('button.dp-count', { title: `Show where it is used (${c.count})`, 'aria-label': `Show the ${c.count} places it is used`, onclick: () => frames.send(it.id, { t: 'mark', i: el.i, value: c.value }) }, icon('target', 12), String(c.count)),
    );
  colors.then((all) => list.replaceChildren(...(all.length ? all.map(row) : [h('span.dp-muted', {}, 'No colours')])));
  return list;
}

/** Export: format, scale, and a button that saves the element (or the screen) to ~/Downloads/Taste. */
export function exportSection(it, el) {
  let format = 'png';
  let scale = '2x';
  const go = () => exportItems([it.id], { format, scale, selector: el && !el.node?.root ? el.anchor?.selector : undefined });
  const button = h('button.btn.btn-line.dp-export', { onclick: go }, icon('download', 14), el ? 'Export element' : 'Export screen');
  return section(
    'Export',
    h(
      'div.dp-rows',
      {},
      h('div.dp-grid', {}, select('export-scale', ['0.5x', '1x', '2x', '3x', '4x'].map((s) => [s, s]), scale, (v) => (scale = v), { aria: 'Scale' }), select('export-format', [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['svg', 'SVG'], ['pdf', 'PDF']], format, (v) => (format = v), { aria: 'Format' })),
      button,
    ),
  );
}
