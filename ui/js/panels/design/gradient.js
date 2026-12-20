import { h } from '../../dom.js';
import { S, emit } from '../../store.js';
import { alpha, field, hex, iconButton, select } from './fields.js';

/**
 * Fill layers as CSS writes them, and the gradient editor. A layer is one
 * entry of `background-image`: a solid colour (a gradient from a colour to
 * itself), a linear, radial or conic gradient, an image, or noise (an SVG
 * turbulence tile). Gradients are edited on a bar of stops, as design tools
 * do: drag a stop, click the bar to add one, pick one to change its colour.
 */

/** Splits at the commas (or spaces) that are not inside parentheses. */
export function splitTop(v, by = ',') {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of String(v || '')) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && (by === ' ' ? /\s/.test(ch) : ch === by)) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const round = (n) => Math.round(n * 10) / 10;
const HEAD = /^(to\b|from\b|at\b|circle\b|ellipse\b|closest-|farthest-|-?[\d.])/;
const SIDES = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270, 'to top right': 45, 'to right top': 45, 'to bottom right': 135, 'to right bottom': 135, 'to bottom left': 225, 'to left bottom': 225, 'to top left': 315, 'to left top': 315 };

function angleOf(s, fallback) {
  const m = /(-?[\d.]+)(deg|turn|rad|grad)/.exec(s || '');
  if (!m) return SIDES[(s || '').trim()] ?? fallback;
  const n = parseFloat(m[1]);
  return round(m[2] === 'turn' ? n * 360 : m[2] === 'rad' ? (n * 180) / Math.PI : m[2] === 'grad' ? n * 0.9 : n);
}

function parseStop(s) {
  const parts = splitTop(s, ' ');
  const pos = [];
  while (parts.length > 1 && /^-?[\d.]+(%|px)?$/.test(parts[parts.length - 1])) pos.unshift(parts.pop());
  const p = pos.find((x) => x.endsWith('%'));
  return { color: parts.join(' '), pos: p != null ? parseFloat(p) : null };
}

/** Stops without a position spread evenly between the ones that have one. */
function spread(stops) {
  if (!stops.length) return stops;
  if (stops[0].pos == null) stops[0].pos = 0;
  if (stops[stops.length - 1].pos == null) stops[stops.length - 1].pos = 100;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].pos != null) continue;
    let j = i;
    while (stops[j].pos == null) j++;
    const a = stops[i - 1].pos;
    const step = (stops[j].pos - a) / (j - i + 1);
    for (let k = i; k < j; k++) stops[k].pos = round(a + step * (k - i + 1));
  }
  return stops;
}

const NOISE = /feTurbulence/;

/** One `background-image` entry as a layer the panel edits. */
export function parseLayer(s) {
  s = s.trim();
  const m = /^(repeating-)?(linear|radial|conic)-gradient\(([\s\S]*)\)$/.exec(s);
  if (m) {
    const type = m[2];
    const parts = splitTop(m[3]);
    const head = parts.length > 1 && HEAD.test(parts[0]) ? parts.shift() : '';
    const stops = spread(parts.map(parseStop));
    if (type === 'linear' && !head && stops.length === 2 && stops[0].color === stops[1].color) return { type: 'solid', color: stops[0].color };
    const at = /\bat\s+(.+)$/.exec(head)?.[1] || 'center';
    return { type, repeating: !!m[1], angle: type === 'linear' ? angleOf(head, 180) : type === 'conic' ? angleOf(/from\s+(\S+)/.exec(head)?.[1], 0) : 0, shape: /circle/.test(head) ? 'circle' : 'ellipse', at, stops };
  }
  const u = /^url\(\s*["']?([\s\S]*?)["']?\s*\)$/.exec(s);
  if (u) {
    let text = u[1];
    try {
      text = decodeURIComponent(u[1]);
    } catch {}
    if (NOISE.test(text)) return { type: 'noise', freq: parseFloat(/baseFrequency=['"]?([\d.]+)/.exec(text)?.[1]) || 0.8, amount: Math.round((parseFloat(/0 0 0 ([\d.]+) 0['"]/.exec(text)?.[1]) || 0.25) * 100) };
    return { type: 'image', url: u[1], fit: 'cover' };
  }
  return { type: 'raw', css: s };
}

const urlSafe = (s) => s.replace(/[\s()'"]/g, (c) => ({ ' ': '%20', '(': '%28', ')': '%29', "'": '%27', '"': '%22' })[c] || encodeURIComponent(c));

/** A tile of grain, as an SVG data URL written without quotes, parentheses or semicolons, so it survives in a style attribute. */
export function noiseUrl({ freq = 0.8, amount = 25 }) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${amount / 100} 0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  return `url(data:image/svg+xml,${urlSafe(encodeURIComponent(svg))})`;
}

/** A layer back into CSS. */
export function layerCss(l) {
  const stops = () => l.stops.map((s) => `${s.color} ${round(s.pos)}%`).join(', ');
  const rep = l.repeating ? 'repeating-' : '';
  if (l.type === 'solid') return `linear-gradient(${l.color}, ${l.color})`;
  if (l.type === 'linear') return `${rep}linear-gradient(${round(l.angle)}deg, ${stops()})`;
  if (l.type === 'radial') return `${rep}radial-gradient(${l.shape} at ${l.at}, ${stops()})`;
  if (l.type === 'conic') return `${rep}conic-gradient(from ${round(l.angle)}deg at ${l.at}, ${stops()})`;
  if (l.type === 'image') return `url(${urlSafe(l.url)})`;
  if (l.type === 'noise') return noiseUrl(l);
  return l.css;
}

/** Mixes two hex colours, for the second stop of a new gradient. */
export function mix(a, b, t) {
  const n = (c) => [1, 3, 5].map((i) => parseInt(hex(c).slice(i, i + 2), 16));
  const [x, y] = [n(a), n(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

/** A layer as another type, keeping its colours. */
export function convert(l, type) {
  const colors = l.type === 'solid' ? [l.color] : l.stops ? l.stops.map((s) => s.color) : ['#d9d9d9'];
  const stops = l.stops && l.stops.length > 1 ? l.stops : [{ color: hex(colors[0]), pos: 0 }, { color: mix(colors[0], '#ffffff', 0.6), pos: 100 }];
  if (type === 'solid') return { type, color: colors[0] };
  if (type === 'image') return { type, url: '', fit: 'cover' };
  if (type === 'noise') return { type, freq: 0.8, amount: 25 };
  return { type, repeating: false, angle: type === 'linear' ? 180 : 0, shape: 'circle', at: 'center', stops: stops.map((s) => ({ ...s })) };
}

/** Which stop is being edited, per element and layer, so a redraw of the panel keeps it. */
const chosen = new Map();
const setChosen = (k, v) => {
  chosen.delete(k);
  chosen.set(k, v);
  if (chosen.size > 60) chosen.delete(chosen.keys().next().value);
};
const keyOf = (n) => `${S.element?.item}:${S.element?.anchor?.selector}:${n}`;

/**
 * The editor of one gradient layer: the bar of stops, the angle (or shape),
 * rotate and reverse, and the chosen stop's colour and position. `save`
 * writes the layer; `live` shows it while a stop is dragged.
 */
export function gradientEditor(l, n, save) {
  let at = Math.min(chosen.get(keyOf(n)) ?? 0, l.stops.length - 1);
  const preview = () => `linear-gradient(90deg, ${l.stops.map((s) => `${s.color} ${round(s.pos)}%`).join(', ')})`;
  const bar = h('div.gr-bar', { title: 'Click to add a stop, drag a stop to move it' });
  const fill = h('div.gr-fill', { style: { background: preview() } });
  const order = () => l.stops.map((s, i) => ({ s, i })).sort((a, b) => a.s.pos - b.s.pos);
  const knobs = l.stops.map((s, i) => {
    const k = h('button.gr-stop', { class: i === at ? 'is-on' : '', style: { left: `${s.pos}%`, '--c': s.color }, 'aria-label': `Stop ${i + 1} at ${round(s.pos)}%`, title: 'Drag to move. Delete removes it.' });
    k.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setChosen(keyOf(n), i);
      knobs.forEach((x, j) => x.classList.toggle('is-on', j === i));
      const r = bar.getBoundingClientRect();
      let moved = false;
      let latest = null;
      let raf = 0;
      S.holding = true;
      const paint = () => {
        raf = 0;
        const m = latest;
        if (!m) return;
        moved = true;
        s.pos = round(Math.max(0, Math.min(100, ((m.clientX - r.left) / r.width) * 100)));
        k.style.left = `${s.pos}%`;
        fill.style.background = preview();
        save(l);
      };
      const move = (m) => {
        latest = m;
        if (!raf) raf = requestAnimationFrame(paint);
      };
      const up = () => {
        if (raf) {
          cancelAnimationFrame(raf);
          paint();
        }
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        S.holding = false;
        if (!moved) emit('element');
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });
    k.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if ((e.key === 'Delete' || e.key === 'Backspace') && l.stops.length > 2) {
        l.stops.splice(i, 1);
        chosen.set(keyOf(n), 0);
        save(l);
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        s.pos = round(Math.max(0, Math.min(100, s.pos + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1))));
        save(l);
      }
    });
    return k;
  });
  bar.addEventListener('pointerdown', (e) => {
    if (e.target !== bar && e.target !== fill) return;
    const r = bar.getBoundingClientRect();
    const pos = round(((e.clientX - r.left) / r.width) * 100);
    const sorted = order();
    const before = [...sorted].reverse().find((x) => x.s.pos <= pos) || sorted[0];
    l.stops.push({ color: before.s.color, pos });
    chosen.set(keyOf(n), l.stops.length - 1);
    save(l);
  });
  bar.append(fill, ...knobs);

  const s = l.stops[at];
  const turn = () => save({ ...l, angle: (l.angle + 90) % 360 });
  const flip = () => save({ ...l, stops: l.stops.map((x) => ({ ...x, pos: round(100 - x.pos) })) });
  const shapeOrAngle =
    l.type === 'radial'
      ? select('gradient-shape', [['circle', 'Circle'], ['ellipse', 'Ellipse']], l.shape, (v) => save({ ...l, shape: v }), { aria: 'Shape' })
      : field('gradient-angle', { value: `${l.angle}`, tag: '∠', unit: '', list: null, aria: 'Angle in degrees', apply: (v) => save({ ...l, angle: parseFloat(v) || 0 }) });
  const swatch = h('input.dp-swatch', { type: 'color', value: hex(s.color), 'aria-label': 'Stop colour' });
  swatch.addEventListener('input', () => {
    s.color = swatch.value;
    fill.style.background = preview();
    knobs[at].style.setProperty('--c', s.color);
    save(l);
  });
  return h(
    'div.gr',
    {},
    bar,
    h('div.gr-tools', {}, shapeOrAngle, l.type !== 'radial' ? iconButton('rotate', 'Rotate 90°', turn) : null, iconButton('swap', 'Reverse the stops', flip), select('gradient-repeat', [['', 'Once'], ['r', 'Repeat']], l.repeating ? 'r' : '', (v) => save({ ...l, repeating: !!v }), { aria: 'Repeat' })),
    h(
      'div.dp-color',
      {},
      swatch,
      field('stop-color', { value: /^rgb/.test(s.color) && alpha(s.color) === 100 ? hex(s.color) : s.color, unit: '', wide: true, list: 'color', aria: 'Stop colour value', apply: (v) => ((s.color = v), save(l)) }),
      field('stop-pos', { value: `${round(s.pos)}`, unit: '', tag: '%', list: null, aria: 'Stop position', apply: (v) => ((s.pos = Math.max(0, Math.min(100, parseFloat(v) || 0))), save(l)) }),
      l.stops.length > 2 ? iconButton('minus', 'Remove this stop', () => (l.stops.splice(at, 1), chosen.set(keyOf(n), 0), save(l))) : null,
    ),
  );
}
