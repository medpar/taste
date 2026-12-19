import { h } from '../../dom.js';
import { setStyle } from '../../canvas/edit.js';
import { clear, colorRow, field, iconButton, section, select, tokenOf } from './fields.js';

/**
 * Radius, blending, fill, outline, border, shadows and filters. Lists (a
 * shadow per row, a filter per row) are read from the CSS value and written
 * back whole, so a row maps to one part of one declaration.
 */

/** Splits a CSS list at top-level commas: "0 1px red, inset 0 0 2px rgb(0, 0, 0)". */
export const splitList = (v) => (v && v !== 'none' ? v.split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean) : []);
const splitSpace = (v) => v.split(/\s+(?![^(]*\))/);

let corners = false;

export function radiusSection(st, own, rerender) {
  const v = parseFloat(st['border-radius']) || 0;
  let body;
  if (corners) {
    const c = (k, tag) => field(`border-${k}-radius`, { value: st[`border-${k}-radius`], own: own.get(`border-${k}-radius`), tag, list: 'radius', min: 0 });
    body = h('div.dp-rows', {}, h('div.dp-grid', {}, c('top-left', '↖'), c('top-right', '↗')), h('div.dp-grid', {}, c('bottom-left', '↙'), c('bottom-right', '↘')));
  } else {
    const range = h('input.dp-range', { type: 'range', min: 0, max: 64, value: Math.min(64, v), 'aria-label': 'Radius' });
    const f = field('border-radius', { value: st['border-radius'] || '0px', own: own.get('border-radius'), ic: 'radius', min: 0 });
    range.addEventListener('input', () => {
      f.querySelector('input').value = range.value;
      setStyle('border-radius', `${range.value}px`);
    });
    body = h('div.dp-flex', {}, range, f);
  }
  return section('Radius', body, { tools: [iconButton('corners', corners ? 'One radius' : 'Radius per corner', () => ((corners = !corners), rerender()), { pressed: corners })] });
}

const BLEND = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
const title = (s) => s[0].toUpperCase() + s.slice(1).replace(/-/g, ' ');

export function blendingSection(st, own) {
  const op = st.opacity == null ? 100 : Math.round(parseFloat(st.opacity) * 100);
  const hidden = st.visibility === 'hidden';
  const opacity = field('opacity', { value: `${op}%`, own: own.has('opacity') ? `${Math.round(parseFloat(own.get('opacity')) * 100)}%` : null, ic: 'drop', unit: '', list: null, aria: 'Opacity', apply: (v) => setStyle('opacity', v === '' ? null : String(Math.max(0, Math.min(100, parseFloat(v))) / 100)) });
  const mode = select('mix-blend-mode', BLEND.map((b) => [b, title(b)]), st['mix-blend-mode'] || 'normal', (v) => setStyle('mix-blend-mode', v === 'normal' ? null : v), { aria: 'Blend mode' });
  return section('Blending', h('div.dp-grid', {}, opacity, mode), { tools: [iconButton(hidden ? 'eye-off' : 'eye', hidden ? 'Show the layer' : 'Hide the layer', () => setStyle('visibility', hidden ? null : 'hidden'))] });
}

export function fillSection(st, own) {
  const color = !clear(st['background-color']);
  const image = st['background-image'] && st['background-image'] !== 'none';
  const rows = [];
  if (color) rows.push(colorRow('background-color', st['background-color'], own.get('background-color') || own.get('background'), { remove: () => (setStyle('background-color', null), setStyle('background', null)) }));
  if (image) rows.push(h('div.dp-color', {}, field('background-image', { value: st['background-image'], own: own.get('background-image'), unit: '', wide: true, list: null }), iconButton('minus', 'Remove', () => setStyle('background-image', null))));
  return section('Fill', rows.length ? h('div.dp-rows', {}, ...rows) : null, { add: color ? null : () => setStyle('background-color', '#d9d9d9') });
}

/** "1px solid rgb(…)" into its width, style and colour. */
function stroke(v) {
  const parts = splitSpace(v || '');
  const width = parts.find((p) => /^[\d.]+px$/.test(p)) || '0px';
  const style = parts.find((p) => /^(solid|dashed|dotted|double|none|hidden|groove|ridge|inset|outset)$/.test(p)) || 'solid';
  const color = parts.filter((p) => p !== width && p !== style).join(' ');
  return { width, style, color };
}

export function outlineSection(st, own) {
  const o = stroke(st.outline);
  const on = o.style !== 'none' && parseFloat(o.width) > 0;
  if (!on) return section('Outline', null, { add: () => setStyle('outline', '1px solid #d9d9d9') });
  const set = (patch) => {
    const n = { ...o, ...patch };
    setStyle('outline', `${n.width} ${n.style} ${n.color}`);
  };
  const owned = stroke(own.get('outline') || '');
  return section(
    'Outline',
    h('div.dp-rows', {}, h('div.dp-grid', {}, field('outline-width', { value: o.width, ic: 'weight', min: 0, apply: (v) => set({ width: v }) }), field('outline-offset', { value: st['outline-offset'] || '0px', own: own.get('outline-offset'), tag: 'Off' })), colorRow('outline-color', o.color, tokenOf(owned.color) ? owned.color : null, { apply: (v) => set({ color: v }), remove: () => setStyle('outline', null) })),
  );
}

const SIDES = [['all', 'All'], ['top', 'Top'], ['right', 'Right'], ['bottom', 'Bottom'], ['left', 'Left']];

export function borderSection(st, own) {
  const all = stroke(st.border);
  const sides = ['top', 'right', 'bottom', 'left'].filter((s) => parseFloat(stroke(st[`border-${s}`]).width) > 0 && stroke(st[`border-${s}`]).style !== 'none');
  if (!sides.length) return section('Border', null, { add: () => setStyle('border', '1px solid #d9d9d9') });
  const side = sides.length === 4 && st.border ? 'all' : sides[0];
  const b = side === 'all' ? all : stroke(st[`border-${side}`]);
  const prop = side === 'all' ? 'border' : `border-${side}`;
  const owned = stroke(own.get(prop) || own.get('border') || '');
  const set = (patch) => {
    const n = { ...b, color: owned.color && tokenOf(owned.color) ? owned.color : b.color, ...patch };
    setStyle(prop, `${n.width} ${n.style} ${n.color}`);
  };
  const move = (next) => {
    const val = `${b.width} ${b.style} ${owned.color || b.color}`;
    for (const s of ['border', 'border-top', 'border-right', 'border-bottom', 'border-left']) setStyle(s, null);
    setStyle(next === 'all' ? 'border' : `border-${next}`, val);
  };
  const styleSel = select('border-style', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']], b.style, (v) => set({ style: v }), { aria: 'Border style' });
  return section(
    'Border',
    h(
      'div.dp-rows',
      {},
      h('div.dp-border', {}, field('border-width', { value: b.width, ic: 'weight', min: 0, apply: (v) => set({ width: v || '0px' }) }), select('border-side', SIDES, side, move, { aria: 'Sides' }), styleSel, iconButton('minus', 'Remove the border', () => ['border', 'border-top', 'border-right', 'border-bottom', 'border-left'].forEach((s) => setStyle(s, null)))),
      colorRow('border-color', b.color, tokenOf(owned.color) ? owned.color : null, { apply: (v) => set({ color: v }) }),
    ),
  );
}

/** "inset 0 1px 2px 0 rgb(…)" into its parts. */
function shadow(s) {
  const inset = /\binset\b/.test(s);
  const parts = splitSpace(s.replace(/\binset\b/, '').trim());
  const nums = parts.filter((p) => /^-?[\d.]+(px)?$/.test(p));
  const color = parts.filter((p) => !nums.includes(p)).join(' ') || 'rgba(0, 0, 0, 0.12)';
  const [x = '0px', y = '0px', blur = '0px', spread = '0px'] = nums;
  return { inset, x, y, blur, spread, color };
}
const write = (list) => setStyle('box-shadow', list.length ? list.map((s) => `${s.inset ? 'inset ' : ''}${s.x} ${s.y} ${s.blur} ${s.spread} ${s.color}`).join(', ') : null);

export function shadowSections(st, own) {
  const all = splitList(st['box-shadow']).map(shadow);
  const ownColors = splitList(own.get('box-shadow') || '').map(shadow).map((s) => s.color);
  const rowsFor = (inset) =>
    all
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.inset === inset)
      .map(({ s, i }) => {
        const patch = (p) => write(all.map((x, j) => (j === i ? { ...x, ...p } : x)));
        const n = (k, tag) => field(`shadow-${k}`, { value: s[k], tag, list: null, aria: `Shadow ${k}`, apply: (v) => patch({ [k]: v || '0px' }) });
        return h('div.dp-rows.dp-shadow', {}, h('div.dp-grid4', {}, n('x', 'X'), n('y', 'Y'), n('blur', 'B'), n('spread', 'S')), colorRow(`shadow-color-${i}`, s.color, tokenOf(ownColors[i]) ? ownColors[i] : null, { apply: (v) => patch({ color: v }), remove: () => write(all.filter((_, j) => j !== i)) }));
      });
  const add = (inset) => () => write([...all, { inset, x: '0px', y: inset ? '1px' : '2px', blur: inset ? '2px' : '8px', spread: '0px', color: 'rgba(0, 0, 0, 0.12)' }]);
  const outer = rowsFor(false);
  const inner = rowsFor(true);
  return [section('Shadow', outer.length ? h('div.dp-rows', {}, ...outer) : null, { add: add(false) }), section('Inner shadow', inner.length ? h('div.dp-rows', {}, ...inner) : null, { add: add(true) })];
}

const FILTERS = [['blur', 'Blur', 'px', 4], ['backdrop-blur', 'Background blur', 'px', 8], ['brightness', 'Brightness', '%', 100], ['contrast', 'Contrast', '%', 100], ['saturate', 'Saturation', '%', 100], ['grayscale', 'Grayscale', '%', 100], ['hue-rotate', 'Hue', 'deg', 0], ['invert', 'Invert', '%', 0]];

export function filtersSection(st) {
  const parse = (v, backdrop) => splitList((v || '').replace(/\)\s+(?=[a-z-]+\()/g, '), ')).map((f) => {
    const m = /^([a-z-]+)\(([^)]*)\)$/.exec(f);
    return m ? { name: backdrop && m[1] === 'blur' ? 'backdrop-blur' : m[1], value: m[2] } : null;
  }).filter(Boolean);
  const list = [...parse(st.filter === 'none' ? '' : st.filter), ...parse(st['backdrop-filter'] === 'none' ? '' : st['backdrop-filter'], true)];
  const save = (next) => {
    const f = next.filter((x) => x.name !== 'backdrop-blur').map((x) => `${x.name}(${x.value})`).join(' ');
    const b = next.filter((x) => x.name === 'backdrop-blur').map((x) => `blur(${x.value})`).join(' ');
    setStyle('filter', f || null);
    setStyle('backdrop-filter', b || null);
  };
  const rows = list.map((f, i) => {
    const def = FILTERS.find((x) => x[0] === f.name) || [f.name, f.name, '', 0];
    const unit = def[2];
    const kind = select('filter-kind', FILTERS.map((x) => [x[0], x[1]]), f.name, (v) => save(list.map((x, j) => (j === i ? { name: v, value: `${FILTERS.find((y) => y[0] === v)[3]}${FILTERS.find((y) => y[0] === v)[2]}` } : x))), { aria: 'Filter' });
    const amount = field(`filter-${i}`, { value: f.value, tag: '', unit, list: null, aria: `${def[1]} amount`, apply: (v) => save(list.map((x, j) => (j === i ? { ...x, value: v } : x))) });
    return h('div.dp-border', {}, kind, amount, iconButton('minus', 'Remove', () => save(list.filter((_, j) => j !== i))));
  });
  return section('Filters', rows.length ? h('div.dp-rows', {}, ...rows) : null, { add: () => save([...list, { name: 'blur', value: '4px' }]) });
}
