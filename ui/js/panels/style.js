import { api } from '../api.js';
import { add, copy, h } from '../dom.js';
import { icon } from '../icons.js';
import { S, on } from '../store.js';
import { setClasses, setStyle } from '../canvas/edit.js';
import * as frames from '../canvas/frames.js';

/**
 * The design panel of a picked element, laid out the way a design tool lays
 * it out: size and layout, radius, blending, fill, border, shadow, text, and
 * the colours used inside. A change shows in the screen at once and is
 * written to the element's `style` attribute in the draft. Token names are
 * offered in every field, so a change can stay on the design system.
 */

const GROUP = { gap: 'space', padding: 'space', margin: 'space', width: 'space', height: 'space', 'font-size': 'type', 'line-height': 'type', 'letter-spacing': 'type', color: 'color', 'background-color': 'color', 'border-radius': 'radius', 'box-shadow': 'shadow', border: 'color' };
const BLEND = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'difference', 'luminosity'];
const WEIGHTS = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
/** The named weights, plus the element's own when a variable font sets one in between. */
const weights = (now) => [...new Set([...Object.keys(WEIGHTS), now])].sort((a, b) => a - b).map((w) => [w, WEIGHTS[w] ? `${WEIGHTS[w]} ${w}` : w]);

/** `a: b; c: d` into a map, as the element's own style attribute says it. */
function parseStyle(s) {
  const map = new Map();
  for (const part of s.split(/;(?![^(]*\))/)) {
    const i = part.indexOf(':');
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
  }
  return map;
}

let tokens = null;
const loadTokens = () =>
  api('GET', '/api/tokens')
    .then((r) => (tokens = r.tokens))
    .catch(() => (tokens = []));
on('tokens-changed', loadTokens);

function lists() {
  return [...new Set(Object.values(GROUP))].map((g) => h('datalist', { id: `tokens-${g}` }, (tokens || []).filter((t) => t.group === g).map((t) => h('option', { value: `var(${t.name})` }, t.value))));
}

/** "rgb(11, 95, 106)" to "#0b5f6a". */
function hex(v) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v || '');
  return m ? '#' + m.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join('') : '#000000';
}
const clear = (v) => !v || /^rgba\(0, 0, 0, 0\)$|^transparent$/.test(v);
const px = (v) => (v && /^-?[\d.]+px$/.test(v) ? String(Math.round(parseFloat(v) * 10) / 10) : v || '');

/** A text field: Enter or leaving it applies, Escape puts it back. `tag` is the short label drawn inside it. */
function input(prop, { value, own, tag, apply = (v) => setStyle(prop, v), list = GROUP[prop], wide = false }) {
  const shown = own ?? value ?? '';
  const el = h('input.dp-input', { value: tag ? px(shown) : shown, placeholder: tag ? px(value) : value || '', spellcheck: false, 'aria-label': prop, list: list ? `tokens-${list}` : null });
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') el.blur();
    if (e.key === 'Escape') {
      el.value = tag ? px(shown) : shown;
      el.blur();
    }
  });
  el.addEventListener('change', () => {
    const v = el.value.trim();
    apply(tag && /^-?\d+(\.\d+)?$/.test(v) ? `${v}px` : v);
  });
  return h('label.dp-field', { class: `${own != null ? 'is-set' : ''}${wide ? ' is-wide' : ''}`, title: own != null ? `${prop}: set on this element` : `${prop}: computed` }, tag ? h('span.dp-tag', {}, tag) : null, el);
}

function select(prop, options, value, apply = (v) => setStyle(prop, v)) {
  const el = h('select.dp-select', { 'aria-label': prop }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
  el.addEventListener('change', () => apply(el.value));
  return el;
}

/** A select drawn at the end of a field, as a design tool shows a size's mode. */
const suffix = (field, sel) => (sel.classList.add('is-suffix'), field.append(sel), field);

function swatch(prop, value) {
  const pick = h('input.dp-swatch', { type: 'color', value: hex(value), 'aria-label': `${prop} colour`, title: 'Pick a colour' });
  pick.addEventListener('input', () => setStyle(prop, pick.value));
  return pick;
}

function section(title, body, { add } = {}) {
  return h('section.dp-sec', {}, h('div.dp-head', {}, h('span', {}, title), add ? h('button.icon-btn.dp-add', { title: `Add ${title.toLowerCase()}`, 'aria-label': `Add ${title.toLowerCase()}`, onclick: add }, icon('plus', 14)) : null), body);
}

/** Size: a number, or Hug (fit-content) or Fill (stretch in the parent's flow). */
function sizeRow(st, own, node) {
  const mode = (prop) => {
    const v = own.get(prop) || '';
    if (v === 'fit-content') return 'hug';
    if (v === '100%' || (/^1/.test(own.get('flex') || '') && ((prop === 'width' && node.pflex === 'row') || (prop === 'height' && node.pflex === 'col')))) return 'fill';
    return 'fixed';
  };
  const apply = (prop) => (m) => {
    const along = (prop === 'width' && node.pflex === 'row') || (prop === 'height' && node.pflex === 'col');
    if (m === 'hug') setStyle(prop, 'fit-content');
    else if (m === 'fill' && along) (setStyle('flex', '1 1 0'), setStyle(prop, null));
    else if (m === 'fill') setStyle(prop, '100%');
    else setStyle(prop, `${Math.round(parseFloat(st[prop]) || 100)}px`);
  };
  const modes = [['fixed', 'Fixed'], ['hug', 'Hug'], ['fill', 'Fill']];
  return h(
    'div.dp-grid',
    {},
    suffix(input('width', { value: st.width, own: own.get('width'), tag: 'W' }), select('width-mode', modes, mode('width'), apply('width'))),
    suffix(input('height', { value: st.height, own: own.get('height'), tag: 'H' }), select('height-mode', modes, mode('height'), apply('height'))),
  );
}

/** Flow (none, down, across), the 3 × 3 alignment grid, gap, padding and clipping. */
function layoutRows(st, own) {
  const flex = /flex/.test(st.display || '');
  const dir = flex ? (/column/.test(st['flex-direction']) ? 'col' : 'row') : 'none';
  const flow = (d) => {
    if (d === 'none') return setStyle('display', 'block');
    setStyle('display', 'flex');
    setStyle('flex-direction', d === 'col' ? 'column' : 'row');
  };
  const rows = [
    h(
      'div.seg.dp-seg',
      { role: 'group', 'aria-label': 'Flow' },
      [['none', 'None', null], ['col', 'Down', 'arrow-down'], ['row', 'Across', 'arrow-right']].map(([d, label, ic]) => h('button', { 'aria-pressed': String(dir === d), title: d === 'none' ? 'No flex layout' : `Flex, ${label.toLowerCase()}`, 'aria-label': label, onclick: () => flow(d) }, ic ? icon(ic, 14) : label)),
    ),
  ];
  if (flex) {
    const pos = (v) => (/center/.test(v || '') ? 1 : /end|right|bottom/.test(v || '') ? 2 : 0);
    const main = pos(st['justify-content']);
    const cross = pos(st['align-items']);
    const KEY = ['flex-start', 'center', 'flex-end'];
    const cells = [];
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) {
        const [m, c] = dir === 'row' ? [x, y] : [y, x];
        cells.push(h('button.dp-dot', { class: m === main && c === cross ? 'is-on' : '', title: `${['Top', 'Middle', 'Bottom'][y]} ${['left', 'centre', 'right'][x]}`, 'aria-label': `Align ${['top', 'middle', 'bottom'][y]} ${['left', 'centre', 'right'][x]}`, onclick: () => (setStyle('justify-content', KEY[m]), setStyle('align-items', KEY[c])) }));
      }
    }
    rows.push(h('div.dp-flex', {}, h('div.dp-align', { role: 'group', 'aria-label': 'Alignment' }, cells), input('gap', { value: st.gap, own: own.get('gap'), tag: 'Gap' })));
  }
  const clip = h('input', { type: 'checkbox', checked: /hidden|clip/.test(st.overflow || '') });
  clip.addEventListener('change', () => setStyle('overflow', clip.checked ? 'hidden' : null));
  rows.push(h('div.dp-grid', {}, input('padding', { value: st.padding, own: own.get('padding'), tag: 'Pad' }), input('margin', { value: st.margin, own: own.get('margin'), tag: 'Mar' })), h('label.dp-check', {}, clip, 'Clip content'));
  return rows;
}

function radiusRow(st, own) {
  const v = parseFloat(st['border-radius']) || 0;
  const range = h('input.dp-range', { type: 'range', min: 0, max: 48, value: Math.min(48, v), 'aria-label': 'Radius' });
  const field = input('border-radius', { value: st['border-radius'], own: own.get('border-radius'), tag: 'R' });
  range.addEventListener('input', () => {
    field.querySelector('input').value = range.value;
    setStyle('border-radius', `${range.value}px`);
  });
  return h('div.dp-flex', {}, range, field);
}

function blendRow(st, own) {
  const op = st.opacity == null ? 100 : Math.round(parseFloat(st.opacity) * 100);
  return h(
    'div.dp-grid',
    {},
    input('opacity', { value: `${op}%`, own: own.has('opacity') ? `${Math.round(parseFloat(own.get('opacity')) * 100)}%` : null, apply: (v) => setStyle('opacity', v ? String(Math.max(0, Math.min(100, parseFloat(v))) / 100) : null), list: null }),
    select('mix-blend-mode', BLEND.map((b) => [b, b[0].toUpperCase() + b.slice(1).replace('-', ' ')]), st['mix-blend-mode'] || 'normal'),
  );
}

/** An opaque colour reads as hex, the way it is usually written; one with alpha keeps its rgba(). */
const shown = (v) => (/^rgb\(/.test(v || '') ? hex(v) : v);
const colorRow = (prop, st, own) => h('div.dp-color', {}, swatch(prop, st[prop]), input(prop, { value: shown(st[prop]), own: own.get(prop), wide: true }));

function textRows(st, own) {
  const now = (st['text-align'] || 'left').replace('start', 'left');
  return h(
    'div.dp-rows',
    {},
    h('div.dp-grid', {}, input('font-size', { value: st['font-size'], own: own.get('font-size'), tag: 'Size' }), select('font-weight', weights(String(st['font-weight'] || '400')), String(st['font-weight'] || '400'))),
    h('div.dp-grid', {}, input('line-height', { value: st['line-height'], own: own.get('line-height'), tag: 'Line' }), input('letter-spacing', { value: st['letter-spacing'], own: own.get('letter-spacing'), tag: 'Track' })),
    colorRow('color', st, own),
    h(
      'div.seg.dp-seg',
      { role: 'group', 'aria-label': 'Text align' },
      [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Justify']].map(([a, label]) => h('button', { 'aria-pressed': String(now === a), onclick: () => setStyle('text-align', a) }, label)),
    ),
  );
}

/** The colours used inside the element, with the tokens that hold them. A click copies the token, or the value. */
function selectionColors(it, el) {
  const list = h('div.dp-colors', {}, h('span.dp-muted', {}, 'Reading colours'));
  const row = (c) =>
    h(
      'button.dp-colorrow',
      { title: c.tokens.length ? `Copy var(${c.tokens[0]})` : 'Copy', onclick: () => copy(c.tokens[0] ? `var(${c.tokens[0]})` : hex(c.value), 'Copied') },
      h('span.dp-chip', { style: { background: c.value } }),
      h('span.dp-cname', { class: c.tokens[0] ? '' : 'is-raw' }, c.tokens[0] ? c.tokens[0].slice(2) : hex(c.value)),
      h('span.dp-muted', {}, String(c.count)),
    );
  (tokens ? Promise.resolve() : loadTokens())
    .then(() => frames.colors(it.id, el.i, tokens.filter((t) => t.group === 'color').map((t) => t.name)))
    .then((r) => list.replaceChildren(...(r?.colors?.length ? r.colors.map(row) : [h('span.dp-muted', {}, 'No colours')])));
  return list;
}

/** The panel for the picked element. Live screens and JSX drafts get a read-only list instead. */
export function styleBlock(it, el) {
  if (!tokens) loadTokens().then(() => S.element === el && document.getElementById('st-lists')?.replaceChildren(...lists()));
  const editable = it.kind === 'html' && el.node?.src?.at != null;
  const st = el.styles || {};
  const own = parseStyle(el.node?.inline || '');
  const block = h('div.dp', {}, h('div', { id: 'st-lists', hidden: true }, lists()));
  if (!editable) {
    add(
      block,
      section('Styles', h('dl.i-styles.mono', {}, Object.entries(st).flatMap(([k, v]) => [h('dt', {}, k), h('dd', { title: v }, v)]))),
      h('p.st-note', {}, it.kind === 'live' ? 'This is the running app. Fork it to a draft to edit styles here.' : it.kind === 'jsx' ? "Edit this JSX screen's styles in its file, or ask your agent." : 'This element is not written in the screen file.'),
      section('Selection colours', selectionColors(it, el)),
    );
    return block;
  }
  const hasFill = !clear(st['background-color']);
  const hasBorder = st.border && !/^0px/.test(st.border);
  const hasShadow = st['box-shadow'] && st['box-shadow'] !== 'none';
  const textual = el.node?.text != null || /^(p|h[1-6]|span|a|label|button|li|td|th|strong|em|small)$/.test(el.anchor?.tag || '');
  add(
    block,
    section('Layout', h('div.dp-rows', {}, sizeRow(st, own, el.node || {}), ...layoutRows(st, own))),
    section('Radius', radiusRow(st, own)),
    section('Blending', blendRow(st, own)),
    section('Fill', hasFill ? colorRow('background-color', st, own) : null, { add: hasFill ? null : () => setStyle('background-color', '#d9d9d9') }),
    section('Border', hasBorder ? input('border', { value: st.border, own: own.get('border'), wide: true }) : null, { add: hasBorder ? null : () => setStyle('border', '1px solid #d9d9d9') }),
    section('Shadow', hasShadow ? input('box-shadow', { value: st['box-shadow'], own: own.get('box-shadow'), wide: true }) : null, { add: hasShadow ? null : () => setStyle('box-shadow', '0 1px 3px rgba(0, 0, 0, 0.12)') }),
    textual ? section('Text', textRows(st, own)) : null,
    section('Selection colours', selectionColors(it, el)),
  );
  const classes = h('input.dp-input', { value: el.node?.classes || '', spellcheck: false, 'aria-label': 'Classes', placeholder: 'No classes' });
  classes.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && classes.blur()));
  classes.addEventListener('change', () => setClasses(classes.value));
  add(block, section('Classes', h('label.dp-field.is-wide', {}, classes)), h('p.st-note', {}, 'Changes are written to the draft as inline styles. Ask your agent to fold them into tokens and classes.'));
  return block;
}
