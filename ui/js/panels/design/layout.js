import { h } from '../../dom.js';
import { icon } from '../../icons.js';
import { setStyle } from '../../canvas/edit.js';
import { sizeMode } from '../../canvas/sizing.js';
import { check, field, iconButton, section, select, suffix } from './fields.js';

/**
 * Layout, flex and position: where the element sits, how it sizes in its
 * parent, and how its own children flow. Every control writes plain CSS to
 * the element's inline style.
 */

function applyMode(prop, st, node) {
  return (m) => {
    const along = (prop === 'width' && node.pflex === 'row') || (prop === 'height' && node.pflex === 'col');
    if (m === 'fit') setStyle(prop, 'fit-content');
    else if (m === 'fill' && along) (setStyle('flex', '1 1 0'), setStyle(prop, null));
    else if (m === 'fill') setStyle(prop, '100%');
    else setStyle(prop, `${Math.round(parseFloat(st[prop]) || 100)}px`);
  };
}

const MODES = [['fixed', 'Fixed'], ['fit', 'Fit'], ['fill', 'Fill']];

/** The angle of a `rotate` or `transform: rotate()`, in degrees. */
function angleOf(st, own) {
  const r = own.get('rotate') || st.rotate;
  if (r && r !== 'none') return parseFloat(r) || 0;
  const m = /matrix\(([^,]+),\s*([^,]+)/.exec(st.transform || '');
  return m ? Math.round((Math.atan2(parseFloat(m[2]), parseFloat(m[1])) * 180) / Math.PI) : 0;
}

/** X, Y, rotation; W and H with their modes; rotate and flip. */
export function layoutSection(el, st, own) {
  const node = el.node || {};
  const r = el.rect || [0, 0, 0, 0];
  const p = node.prect || [0, 0];
  const absolute = /absolute|fixed/.test(st.position || '');
  // In the flow an element's place comes from its parent; X and Y move it only when it is absolute.
  const pos = (prop, v) =>
    field(prop, {
      value: `${v}px`,
      own: absolute ? own.get(prop === 'x' ? 'left' : 'top') : null,
      tag: prop.toUpperCase(),
      list: 'space',
      title: absolute ? `${prop === 'x' ? 'left' : 'top'} in the parent` : `${prop.toUpperCase()} in the parent. Turn on Absolute position to move it freely.`,
      apply: (val) => (absolute ? setStyle(prop === 'x' ? 'left' : 'top', val) : null),
    });
  const angle = angleOf(st, own);
  const flip = (axis) => {
    const t = own.get('scale') || '';
    const [sx, sy] = t ? t.split(/\s+/).map(Number).concat(1).slice(0, 2) : [1, 1];
    const next = axis === 'x' ? [-sx, sy] : [sx, -sy];
    setStyle('scale', next[0] === 1 && next[1] === 1 ? null : `${next[0]} ${next[1]}`);
  };
  const rows = h(
    'div.dp-rows',
    {},
    h('div.dp-grid3', {}, pos('x', r[0] - p[0]), pos('y', r[1] - p[1]), field('rotate', { value: `${angle}deg`, own: own.get('rotate'), ic: 'angle', unit: 'deg', list: null, aria: 'Rotation', apply: (v) => setStyle('rotate', /^0(deg)?$/.test(v) ? null : v) })),
    h(
      'div.dp-grid',
      {},
      suffix(field('width', { value: st.width, own: own.get('width'), tag: 'W', min: 0 }), select('width-mode', MODES, sizeMode('width', own, node), applyMode('width', st, node), { aria: 'Width mode' })),
      suffix(field('height', { value: st.height, own: own.get('height'), tag: 'H', min: 0 }), select('height-mode', MODES, sizeMode('height', own, node), applyMode('height', st, node), { aria: 'Height mode' })),
    ),
  );
  const tools = [iconButton('rotate', 'Rotate 90°', () => setStyle('rotate', `${(angle + 90) % 360 || 0}deg`)), iconButton('flip-x', 'Flip horizontally', () => flip('x')), iconButton('flip-y', 'Flip vertically', () => flip('y'))];
  return section('Layout', rows, { tools });
}

const KEY = ['flex-start', 'center', 'flex-end'];
const at = (v) => (/center/.test(v || '') ? 1 : /end|right|bottom/.test(v || '') ? 2 : 0);

/** The 3 × 3 grid: where the children sit. The active cell draws bars along the flow, as Paper does. */
function alignGrid(st, dir) {
  const main = at(st['justify-content']);
  const cross = at(st['align-items']);
  const between = /space-between/.test(st['justify-content'] || '');
  const cells = [];
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      const [m, c] = dir === 'row' ? [x, y] : [y, x];
      const on = c === cross && (between || m === main);
      cells.push(
        h(
          'button.dp-dot',
          {
            class: on ? `is-on is-${dir}` : '',
            title: `${['Top', 'Middle', 'Bottom'][y]} ${['left', 'centre', 'right'][x]}`,
            'aria-label': `Align ${['top', 'middle', 'bottom'][y]} ${['left', 'centre', 'right'][x]}`,
            // A second click on the active cell spreads the children apart.
            onclick: () => (on && !between ? setStyle('justify-content', 'space-between') : (setStyle('justify-content', KEY[m]), setStyle('align-items', KEY[c]))),
            ondblclick: () => setStyle('justify-content', 'space-between'),
          },
          h('i'),
        ),
      );
    }
  }
  return h('div.dp-align', { role: 'group', 'aria-label': 'Alignment' }, cells);
}

function paddingRows(st, own, perSide) {
  if (perSide) {
    const side = (s, label) => field(`padding-${s}`, { value: st[`padding-${s}`], own: own.get(`padding-${s}`), tag: label, min: 0 });
    return [h('div.dp-grid', {}, side('left', 'L'), side('top', 'T')), h('div.dp-grid', {}, side('right', 'R'), side('bottom', 'B'))];
  }
  const x = st['padding-left'] === st['padding-right'] ? st['padding-left'] : '';
  const y = st['padding-top'] === st['padding-bottom'] ? st['padding-top'] : '';
  const both = (a, b) => (v) => (setStyle('padding', null), setStyle(a, v), setStyle(b, v));
  return [
    h(
      'div.dp-grid',
      {},
      field('padding-x', { value: x || 'Mixed', own: own.get('padding-left') && own.get('padding-left') === own.get('padding-right') ? own.get('padding-left') : null, ic: 'pad-x', list: 'space', min: 0, aria: 'Horizontal padding', apply: both('padding-left', 'padding-right') }),
      field('padding-y', { value: y || 'Mixed', own: own.get('padding-top') && own.get('padding-top') === own.get('padding-bottom') ? own.get('padding-top') : null, ic: 'pad-y', list: 'space', min: 0, aria: 'Vertical padding', apply: both('padding-top', 'padding-bottom') }),
    ),
  ];
}

let perSide = false;

/** Flex: alignment, direction, wrap, gap and padding. Without flex, a + turns it on. */
export function flexSection(el, st, own, rerender) {
  const flex = /flex/.test(st.display || '');
  if (!flex) {
    return h(
      'div',
      {},
      section('Flex', null, { add: () => (setStyle('display', 'flex'), setStyle('flex-direction', 'column')) }),
      section('Padding', h('div.dp-rows', {}, ...paddingRows(st, own, perSide)), { tools: [sidesToggle(rerender)] }),
    );
  }
  const dir = /column/.test(st['flex-direction']) ? 'col' : 'row';
  const wrap = /^wrap/.test(st['flex-wrap'] || '');
  const direction = h(
    'div.seg.dp-seg.dp-dir',
    { role: 'group', 'aria-label': 'Direction' },
    h('button', { 'aria-pressed': String(dir === 'col'), title: 'Down', 'aria-label': 'Down', onclick: () => setStyle('flex-direction', 'column') }, icon('arrow-down', 14)),
    h('button', { 'aria-pressed': String(dir === 'row'), title: 'Across', 'aria-label': 'Across', onclick: () => setStyle('flex-direction', 'row') }, icon('arrow-right', 14)),
    h('button', { 'aria-pressed': String(wrap), title: 'Wrap', 'aria-label': 'Wrap', onclick: () => setStyle('flex-wrap', wrap ? null : 'wrap') }, icon('wrap', 14)),
  );
  const gap = field('gap', { value: /space-between/.test(st['justify-content'] || '') ? 'Auto' : st.gap || '0px', own: own.get('gap'), ic: 'gap', min: 0 });
  const body = h('div.dp-rows', {}, h('div.dp-flexgrid', {}, alignGrid(st, dir), h('div.dp-rows', {}, direction, gap)), ...paddingRows(st, own, perSide));
  return section('Flex', body, { remove: () => (setStyle('display', null), setStyle('flex-direction', null), setStyle('gap', null)), tools: [sidesToggle(rerender)] });
}

function sidesToggle(rerender) {
  return iconButton('sides', perSide ? 'Padding by axis' : 'Padding per side', () => ((perSide = !perSide), rerender()), { pressed: perSide });
}

/** Absolute position ⌥P and Clip content ⌥C. */
export function positionChecks(st) {
  return h(
    'div.dp-sec.dp-checks',
    {},
    check('Absolute position', /absolute/.test(st.position || ''), (on) => setStyle('position', on ? 'absolute' : null), '⌥P'),
    check('Clip content', /hidden|clip/.test(st.overflow || ''), (on) => setStyle('overflow', on ? 'hidden' : null), '⌥C'),
  );
}
