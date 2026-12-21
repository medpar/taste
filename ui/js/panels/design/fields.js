import { add as append, h } from '../../dom.js';
import { icon } from '../../icons.js';
import { calc } from '../../calc.js';
import { S } from '../../store.js';
import { setStyle } from '../../canvas/edit.js';

/**
 * The controls of the design panel: number fields whose label scrubs the
 * value, selects, colour swatches, token chips and sections. A field shows
 * the element's own value when it sets one, else the computed value as a
 * placeholder.
 */

/** Which token group a property's suggestions come from. */
export const GROUP = { gap: 'space', padding: 'space', 'padding-top': 'space', 'padding-right': 'space', 'padding-bottom': 'space', 'padding-left': 'space', margin: 'space', width: 'space', height: 'space', top: 'space', left: 'space', 'font-size': 'type', 'line-height': 'type', 'letter-spacing': 'type', 'font-family': 'type', color: 'color', 'background-color': 'color', 'border-color': 'color', 'outline-color': 'color', 'border-radius': 'radius', 'box-shadow': 'shadow' };

export const hex = (v) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v || '');
  return m ? '#' + m.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join('') : /^#[0-9a-f]{3,8}$/i.test(v || '') ? v : '#000000';
};
export const alpha = (v) => {
  const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(v || '');
  return m ? Math.round(parseFloat(m[1]) * 100) : 100;
};
export const clear = (v) => !v || /^rgba\(0, 0, 0, 0\)$|^transparent$|^none$/.test(v);
const unitRe = new Map();
export const px = (v, unit = 'px') => {
  let re = unitRe.get(unit);
  if (!re) unitRe.set(unit, (re = new RegExp(`^(-?[\\d.]+)${unit}$`)));
  const m = re.exec(String(v || '').trim());
  return m ? String(Math.round(parseFloat(m[1]) * 10) / 10) : v || '';
};
export const tokenOf = (v) => /^var\((--[\w-]+)\)$/.exec(String(v || '').trim())?.[1] || null;

export { parseStyle } from '../../canvas/sizing.js';

const stop = (e) => e.stopPropagation();

/**
 * A text field. Enter or leaving it applies, Escape puts it back, ↑ ↓ step
 * a number (⇧ by 10), a sum such as 16*2 is worked out, and dragging its
 * label scrubs the value.
 */
export function field(prop, { value, own, tag, ic, apply = (v) => setStyle(prop, v), list = GROUP[prop], wide = false, unit = 'px', min = -Infinity, title, aria }) {
  const shown = own ?? value ?? '';
  const numeric = unit !== '';
  const show = (v) => (numeric ? px(v, unit) : v);
  const el = h('input.dp-input', { value: show(shown), placeholder: show(value), spellcheck: false, 'aria-label': aria || prop, list: list ? `tokens-${list}` : null });
  const commit = (raw) => {
    const sum = numeric ? calc(raw) : null;
    const v = sum == null ? String(raw).trim() : String(Math.max(min, sum));
    apply(numeric && /^-?\d+(\.\d+)?$/.test(v) ? `${v}${unit}` : v);
  };
  el.addEventListener('keydown', (e) => {
    stop(e);
    if (e.key === 'Enter') el.blur();
    if (e.key === 'Escape') {
      el.value = show(shown);
      el.blur();
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && numeric) {
      const n = parseFloat(el.value || el.placeholder);
      if (Number.isNaN(n)) return;
      e.preventDefault();
      el.value = String(Math.max(min, Math.round((n + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)) * 10) / 10));
      commit(el.value);
    }
  });
  el.addEventListener('change', () => commit(el.value));
  const label = tag || ic ? h('span.dp-tag', { class: numeric ? 'is-scrub' : '' }, ic ? icon(ic, 12) : tag) : null;
  if (label && numeric) scrub(label, el, (v) => commit(v), min);
  const set = own != null && own !== '';
  return h('label.dp-field', { class: `${set ? 'is-set' : ''}${wide ? ' is-wide' : ''}`, title: title || (set ? `${prop}: set on this element` : `${prop}: computed`) }, label, el);
}

/** Dragging a label left or right changes the number in its field, as design tools do. */
function scrub(label, input, apply, min) {
  label.addEventListener('pointerdown', (e) => {
    const start = parseFloat(input.value || input.placeholder);
    if (Number.isNaN(start)) return;
    e.preventDefault();
    try {
      label.setPointerCapture(e.pointerId);
    } catch {}
    const x0 = e.clientX;
    let latest = null;
    let raf = 0;
    S.holding = true;
    document.body.classList.add('is-scrubbing');
    const stepApply = () => {
      raf = 0;
      const m = latest;
      if (!m) return;
      const step = m.shiftKey ? 10 : m.altKey ? 0.1 : 1;
      const v = Math.max(min, Math.round((start + Math.round((m.clientX - x0) / 2) * step) * 10) / 10);
      if (String(v) === input.value) return;
      input.value = String(v);
      apply(input.value);
    };
    const move = (m) => {
      latest = m;
      if (!raf) raf = requestAnimationFrame(stepApply);
    };
    const up = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        stepApply();
      }
      S.holding = false;
      document.body.classList.remove('is-scrubbing');
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
}

export function select(prop, options, value, apply = (v) => setStyle(prop, v), { aria, cls = '' } = {}) {
  const el = h(`select.dp-select${cls}`, { 'aria-label': aria || prop }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
  el.addEventListener('change', () => apply(el.value));
  el.addEventListener('keydown', stop);
  return el;
}

/** A select drawn at the end of a field, as a design tool shows a size's mode. */
export const suffix = (fieldEl, sel) => (sel.classList.add('is-suffix'), fieldEl.append(sel), fieldEl);

export function swatch(prop, value, apply = (v) => setStyle(prop, v)) {
  const pick = h('input.dp-swatch', { type: 'color', value: hex(value), 'aria-label': `${prop} colour`, title: 'Pick a colour' });
  pick.addEventListener('input', () => apply(pick.value));
  return pick;
}

export const iconButton = (name, title, onclick, { pressed, size = 14, cls = '' } = {}) =>
  h(`button.icon-btn.dp-ib${cls}`, { title, 'aria-label': title, 'aria-pressed': pressed == null ? null : String(!!pressed), onclick }, icon(name, size));

/** The colours used in the picked element, by value, with the token that holds each: set by the panel for its rows. */
let named = Promise.resolve(new Map());
export const setNamed = (p) => (named = p);

/**
 * A colour, or a token holding one: a token shows as a chip with its name,
 * and the unlink button replaces it with the value it stands for.
 */
export function colorRow(prop, computed, own, { apply = (v) => setStyle(prop, v), remove, hidden, onToggle } = {}) {
  const raw = /^rgb/.test(computed || '') ? hex(computed) : computed;
  const plain = () => field(prop, { value: raw, own: own && /^rgb/.test(own) ? hex(own) : own, unit: '', wide: true, apply });
  // A token shows as a chip with its name; clicking it edits the value, the unlink button writes the colour itself.
  const chip = (name, from) => h('button.dp-token', { title: `var(${name})${from ? ', from the stylesheet' : ''}: click to edit`, onclick: (e) => e.currentTarget.replaceWith(plain()) }, h('span.dp-tname', {}, name.slice(2)));
  const unlink = () => iconButton('unlink', 'Detach from the token', () => apply(raw));
  const token = tokenOf(own);
  const value = token ? chip(token) : plain();
  const row = h(
    'div.dp-color',
    { class: hidden ? 'is-hidden' : '' },
    swatch(prop, computed, apply),
    value,
    h('span.dp-pct', { title: 'Opacity of this colour' }, `${alpha(computed)}%`),
    token ? unlink() : null,
    onToggle ? iconButton(hidden ? 'eye-off' : 'eye', hidden ? 'Show' : 'Hide', onToggle) : null,
    remove ? iconButton('minus', 'Remove', remove) : null,
  );
  // With no value of its own, the colour may still come from a token through a class: show which.
  if (!own)
    named.then((map) => {
      const name = map.get(computed);
      if (name && value.isConnected) value.replaceWith(chip(name, true));
    });
  return row;
}

/** A titled section, with an add (+) or remove (−) button and any icons of its own in the header. */
/** Sections folded away, by title, kept across elements and visits. */
const FOLD_KEY = 'taste.dp.folded';
const folded = new Set(
  (() => {
    try {
      return JSON.parse(localStorage.getItem(FOLD_KEY) || '[]');
    } catch {
      return [];
    }
  })(),
);

/** A section of the panel. One with something in it folds from its title, as the left panel's sections do. */
export function section(title, body, { add, remove, tools = [], open = true } = {}) {
  const full = open && body;
  const isFolded = folded.has(title);
  const sec = h('section.dp-sec', { class: full ? (isFolded ? 'is-folded' : '') : 'is-empty' });
  let bodyEl = null;
  let built = false;
  const ensureBody = () => {
    if (built || !full) return;
    built = true;
    bodyEl = h('div.dp-body', {}, typeof body === 'function' ? body() : body);
    sec.append(bodyEl);
  };
  const fold = (e) => {
    const shut = sec.classList.toggle('is-folded');
    shut ? folded.add(title) : folded.delete(title);
    if (!shut) ensureBody();
    try {
      localStorage.setItem(FOLD_KEY, JSON.stringify([...folded]));
    } catch {}
    e.currentTarget.setAttribute('aria-expanded', String(!shut));
    e.currentTarget.firstChild.classList.toggle('is-open', !shut);
  };
  const name = full
    ? h('button.dp-title', { 'aria-expanded': String(!isFolded), title: `Show or hide ${title.toLowerCase()}`, onclick: fold }, h('span.twisty', { class: isFolded ? '' : 'is-open' }, icon('chevron', 12)), title)
    : h('span', {}, title);
  const head = h('div.dp-head', {}, name, h('span.dp-tools', {}, ...tools, add ? iconButton('plus', `Add ${title.toLowerCase()}`, add) : null, remove ? iconButton('minus', `Remove ${title.toLowerCase()}`, remove) : null));
  append(sec, head);
  if (full && !isFolded) ensureBody();
  return sec;
}

/** A checkbox with its shortcut, as Paper shows Absolute position ⌥P. */
export function check(label, checked, onchange, key) {
  const box = h('input', { type: 'checkbox', checked });
  box.addEventListener('change', () => onchange(box.checked));
  return h('label.dp-check', {}, box, h('span', {}, label), key ? h('kbd.dp-key', {}, key) : null);
}
