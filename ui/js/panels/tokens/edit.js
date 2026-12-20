import { api } from '../../api.js';
import { copy, h } from '../../dom.js';
import { icon } from '../../icons.js';
import { S, emit, on } from '../../store.js';
import { swatch } from './swatch.js';
import { KIND, create, darkScope, duplicate, remove, rename, resolve, setValue, toHex, tokenByName, valueIn } from './model.js';

/**
 * The editor a token opens in, beside the left panel: a large preview, the
 * name, the value and, when the project has one, the dark value. Changes save
 * as they are made and undo with ⌘Z.
 */

let pop = null;
let anchor = null;

/** A click into a field selects what it holds, so typing replaces it. */
function selectOnFocus(input) {
  let fresh = false;
  input.addEventListener('focus', () => ((fresh = true), input.select()));
  input.addEventListener('mouseup', (e) => (fresh && e.preventDefault(), (fresh = false)));
  return input;
}

function syncOpenHighlight() {
  for (const r of document.querySelectorAll('#left .tk-row.is-open')) r.classList.remove('is-open');
  if (S.tokenOpen) document.querySelector(`#left .tk-row[data-token="${CSS.escape(S.tokenOpen)}"]`)?.classList.add('is-open');
}

export function closeToken() {
  pop?.remove();
  pop = null;
  anchor = null;
  removeEventListener('pointerdown', outside, true);
  removeEventListener('keydown', esc, true);
  if (S.tokenOpen) {
    S.tokenOpen = null;
    syncOpenHighlight();
  }
}

const outside = (e) => pop && !pop.contains(e.target) && !e.target.closest?.('.tk-row, .menu') && closeToken();
const esc = (e) => e.key === 'Escape' && pop && !e.target.closest?.('.menu') && (e.stopPropagation(), closeToken());

function place() {
  if (!pop || !anchor) return;
  const side = document.getElementById('left').getBoundingClientRect();
  const r = anchor.isConnected ? anchor.getBoundingClientRect() : { top: parseFloat(pop.style.top) || 120 };
  pop.style.left = `${side.right + 8}px`;
  pop.style.top = `${Math.max(52, Math.min(r.top - 8, innerHeight - pop.offsetHeight - 12))}px`;
}

/** A value field: the colour well opens the system picker; the text takes any CSS value or var(--other). */
function valueField(t, scope, label) {
  const own = valueIn(t, scope);
  const shown = own ?? '';
  const input = h('input.input', { value: shown, placeholder: scope ? `Same as ${darkScope() ? 'light' : 'base'}` : '', spellcheck: false, 'aria-label': `${label} value of ${t.name}` });
  const save = async (v) => (await setValue(t, v, scope)) || (input.value = shown);
  selectOnFocus(input);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') (input.value = shown), input.blur();
  });
  input.addEventListener('change', () => save(input.value.trim()));
  let well = null;
  if (t.group === 'color') {
    const resolved = resolve(own ?? t.value, scope);
    const chip = h('i', { style: { background: resolved } });
    const picker = h('input', { type: 'color', value: toHex(resolved) || '#000000', 'aria-label': `Pick ${label.toLowerCase()} colour`, tabIndex: -1 });
    let timer = 0;
    picker.addEventListener('input', () => {
      input.value = picker.value;
      chip.style.background = picker.value;
      clearTimeout(timer);
      timer = setTimeout(() => save(picker.value), 160);
    });
    well = h('label.tk-well', { title: 'Pick a colour' }, chip, picker);
  }
  return h('label.tk-field', {}, h('span', {}, label), h('span.tk-input', {}, well, input));
}

function nameField(t) {
  const input = selectOnFocus(h('input.input', { value: t.name.slice(2), spellcheck: false, 'aria-label': 'Name' }));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') (input.value = t.name.slice(2)), input.blur();
  });
  input.addEventListener('change', async () => {
    const next = input.value.trim().replace(/^-*/, '');
    if (!next) return (input.value = t.name.slice(2));
    const r = await rename(t, next);
    if (r) open(r);
    else input.value = t.name.slice(2);
  });
  return h('label.tk-field', {}, h('span', {}, 'Name'), h('span.tk-input.has-prefix', {}, h('i', {}, '--'), input));
}

const usesCache = new Map();
on('state frames', () => usesCache.clear());

function uses(t) {
  const line = h('p.tk-uses', {}, ' ');
  const cached = usesCache.get(t.name);
  const show = (r) => (line.textContent = r.uses.length ? `Used in ${r.uses.length} file${r.uses.length > 1 ? 's' : ''} in taste/` : 'Not used by any screen yet');
  if (cached) {
    show(cached);
    return line;
  }
  api('GET', `/api/tokens/uses?name=${encodeURIComponent(t.name)}`)
    .then((r) => {
      usesCache.set(t.name, r);
      show(r);
    })
    .catch(() => (line.textContent = ''));
  return line;
}

function open(t) {
  const changed = S.tokenOpen !== t.name;
  S.tokenOpen = t.name;
  const dark = darkScope();
  const kids = [
    h(
      'div.tk-pop-head',
      {},
      h('b', {}, KIND[t.group] || 'Token'),
      h('button.icon-btn', { title: `Copy var(${t.name})`, 'aria-label': 'Copy the variable', onclick: () => copy(`var(${t.name})`) }, icon('code')),
      h('button.icon-btn', { title: 'Duplicate', 'aria-label': 'Duplicate', onclick: async () => { const c = await duplicate(t); if (c) open(c); } }, icon('copy')),
      h('button.icon-btn', { title: 'Delete', 'aria-label': 'Delete', onclick: async () => (await remove(t)) && closeToken() }, icon('trash')),
      h('button.icon-btn', { title: 'Close  Esc', 'aria-label': 'Close', onclick: closeToken }, icon('close')),
    ),
    h('div.tk-preview', { class: `is-${t.group}` }, swatch(t, true)),
    nameField(t),
    valueField(t, null, dark ? 'Light' : 'Value'),
    dark ? valueField(t, dark, 'Dark') : null,
    t.description ? h('p.tk-about', {}, t.description) : null,
    uses(t),
  ];
  if (!pop) {
    pop = h('div.tk-pop', { role: 'dialog', 'aria-label': `Token ${t.name}` });
    document.body.append(pop);
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', esc, true);
  }
  pop.replaceChildren(...kids.filter(Boolean));
  place();
  if (changed) syncOpenHighlight();
}

/** Opens a token from its row in the list. A second click on the same row closes it. */
export function editToken(t, row) {
  if (S.tokenOpen === t.name && pop) return closeToken();
  anchor = row;
  open(t);
}

/** A new token: a name and a value, in the same editor. */
export function newToken(button) {
  closeToken();
  anchor = button;
  const name = h('input.input', { placeholder: 'color-accent', spellcheck: false, 'aria-label': 'Name' });
  const value = h('input.input', { placeholder: '#2468f2', spellcheck: false, 'aria-label': 'Value' });
  const add = async () => {
    const n = name.value.trim().replace(/^-*/, '');
    if (!n || !value.value.trim()) return (n ? value : name).focus();
    const r = await create(`--${n}`, value.value.trim());
    const t = r && tokenByName(`--${n}`);
    if (t) open(t);
  };
  for (const el of [name, value]) el.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && add()));
  pop = h(
    'div.tk-pop',
    { role: 'dialog', 'aria-label': 'New token' },
    h('div.tk-pop-head', {}, h('b', {}, 'New token'), h('button.icon-btn', { title: 'Close  Esc', 'aria-label': 'Close', onclick: closeToken }, icon('close'))),
    h('label.tk-field', {}, h('span', {}, 'Name'), h('span.tk-input.has-prefix', {}, h('i', {}, '--'), name)),
    h('label.tk-field', {}, h('span', {}, 'Value'), h('span.tk-input', {}, value)),
    h('div.tk-pop-foot', {}, h('button.btn.btn-solid', { onclick: add }, 'Add token')),
  );
  document.body.append(pop);
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', esc, true);
  place();
  setTimeout(() => name.focus());
}

on('side', () => S.side !== 'tokens' && closeToken());
on('tokens theme', () => {
  // Keep the editor beside its row after the list redraws, and on the token's new values unless one is being typed.
  if (!pop || !S.tokenOpen) return;
  const t = tokenByName(S.tokenOpen);
  if (!t) return closeToken();
  anchor = document.querySelector(`#left .tk-row[data-token="${CSS.escape(S.tokenOpen)}"]`) || anchor;
  if (pop.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') place();
  else open(t);
});
