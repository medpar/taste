import { copy, h, menu } from '../../dom.js';
import { icon } from '../../icons.js';
import { S, emit } from '../../store.js';
import { setTheme } from '../../canvas/theme.js';
import { editToken, newToken } from './edit.js';
import { swatch } from './swatch.js';
import { exportDialog, importDialog } from './io.js';
import { GROUP, darkScope, duplicate, refresh, remove, scopesOf, shownValue, tokenData, tokenFailed, valueIn } from './model.js';

/**
 * The Tokens tab of the left panel: every token in one list, grouped by kind,
 * found by name or value. A click opens the token in a small editor; the switch
 * at the top shows the screens, and the values, in light or dark.
 */

let query = '';
let searching = false;
let focusSearch = false;
let only = null; // {label, names} when a check narrows the list

function rowMenu(e, t) {
  e.preventDefault();
  menu(e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY } : e.currentTarget, [
    { label: `Copy var(${t.name})`, run: () => copy(`var(${t.name})`) },
    { label: 'Copy value', run: () => copy(shownValue(t)) },
    { label: 'Duplicate', run: () => duplicate(t) },
    '-',
    { label: 'Delete', danger: true, run: () => remove(t) },
  ]);
}

function row(t, flagged) {
  const own = valueIn(t, S.theme) !== undefined;
  return h(
    'button.tk-row',
    {
      'data-token': t.name,
      class: [flagged ? 'is-flagged' : '', S.tokenOpen === t.name ? 'is-open' : ''].join(' '),
      title: t.description || t.name,
      onclick: (e) => editToken(t, e.currentTarget),
      oncontextmenu: (e) => rowMenu(e, t),
    },
    swatch(t),
    h('span.tk-name', {}, t.name.slice(2)),
    h('span.tk-value', { class: own ? '' : 'is-inherited' }, shownValue(t)),
  );
}

function head(count) {
  const more = (e) =>
    menu(e.currentTarget, [
      { label: 'Import tokens…', run: importDialog },
      { label: 'Export tokens…', run: exportDialog, disabled: !count },
      ...otherScopes().map((s) => ({ label: `Show ${s}`, run: () => setTheme(s) })),
    ]);
  return h(
    'div.side-head',
    {},
    h('span', {}, `${count} token${count === 1 ? '' : 's'}`),
    h(
      'span.tk-tools',
      {},
      h('button.icon-btn', { title: 'Find a token', 'aria-label': 'Find a token', 'aria-pressed': String(searching), onclick: () => ((searching = !searching), (focusSearch = searching), searching || (query = ''), emit('tokens')) }, icon('search')),
      h('button.icon-btn', { title: 'New token', 'aria-label': 'New token', onclick: (e) => newToken(e.currentTarget) }, icon('plus')),
      h('button.icon-btn', { title: 'Import, export and scopes', 'aria-label': 'More', onclick: more }, icon('more')),
    ),
  );
}

const otherScopes = () => scopesOf().filter((s) => s !== darkScope());

/** Light and dark: what the values in the list and the screens on the canvas show. */
function themeSwitch() {
  const dark = darkScope();
  if (!dark && !S.theme) return null;
  const pick = (scope, label, title) => h('button', { 'aria-pressed': String((S.theme || null) === scope), title, onclick: () => setTheme(scope) }, label);
  const other = S.theme && S.theme !== dark ? S.theme : null;
  return h(
    'div.tk-theme',
    {},
    h('div.seg', { role: 'group', 'aria-label': 'Theme' }, pick(null, dark ? 'Light' : 'Base', 'The base values'), dark ? pick(dark, 'Dark', dark) : null, other ? pick(other, other.replace(/^[.:]|^@media\s*/g, '').slice(0, 14), other) : null),
  );
}

function checks(findings) {
  if (!findings.length) return null;
  const warn = findings.filter((f) => f.level === 'warn').length;
  const open = (e) =>
    menu(
      e.currentTarget,
      findings.map((f) => ({ label: f.message.length > 64 ? f.message.slice(0, 62) + '…' : f.message, run: () => ((only = { label: f.message, names: new Set(f.tokens) }), emit('tokens')) })),
    );
  return h('button.tk-checks', { class: warn ? 'is-warn' : '', onclick: open }, `${findings.length} check${findings.length > 1 ? 's' : ''}${warn ? `, ${warn} to look at` : ''}`);
}

export function renderTokens() {
  const data = tokenData();
  if (!data) {
    if (tokenFailed()) return [h('div.empty', {}, h('b', {}, 'Could not load tokens'), h('button.btn', { onclick: refresh, style: { marginTop: '8px' } }, 'Try again'))];
    refresh();
    return [h('div.empty', {}, 'Loading tokens')];
  }
  const flagged = new Set();
  for (const f of data.findings) if (f.level === 'warn') for (const name of f.tokens) flagged.add(name);
  const list = h('div.side-scroll.tk-list');
  const groupKeys = Object.keys(GROUP);
  const draw = () => {
    const q = query.trim().toLowerCase().replace(/^--/, '');
    const buckets = new Map();
    for (const t of data.tokens) {
      if (only && !only.names.has(t.name)) continue;
      if (q && !t.name.toLowerCase().includes(q) && !shownValue(t).toLowerCase().includes(q)) continue;
      let arr = buckets.get(t.group);
      if (!arr) buckets.set(t.group, (arr = []));
      arr.push(t);
    }
    const groups = [];
    for (const g of groupKeys) {
      const items = buckets.get(g);
      if (items?.length) groups.push([g, items]);
    }
    const frag = document.createDocumentFragment();
    if (only) frag.append(h('button.tk-only', { title: only.label, onclick: () => ((only = null), emit('tokens')) }, icon('close', 12), h('span', {}, only.label)));
    if (groups.length) {
      for (const [g, items] of groups) {
        frag.append(h('section.tk-group', {}, h('div.tk-group-head', {}, GROUP[g], h('span', {}, String(items.length))), items.map((t) => row(t, flagged.has(t.name)))));
      }
    } else {
      frag.append(h('div.empty', {}, data.tokens.length ? 'No token matches.' : [h('b', {}, 'No tokens yet'), 'Import the CSS variables or token JSON your project has, or add the first one with +.']));
    }
    const chk = checks(data.findings);
    if (chk) frag.append(chk);
    list.replaceChildren(frag);
  };
  draw();
  let searchTimer = 0;
  const search =
    searching || query
      ? h('input.input.tk-search', {
          type: 'search',
          placeholder: 'Name or value',
          value: query,
          'aria-label': 'Find a token',
          spellcheck: false,
          oninput: (e) => {
            query = e.target.value;
            if (data.tokens.length > 100) {
              clearTimeout(searchTimer);
              searchTimer = setTimeout(draw, 50);
            } else draw();
          },
          onkeydown: (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') (clearTimeout(searchTimer), (query = ''), (searching = false), emit('tokens'));
          },
        })
      : null;
  if (search && focusSearch) setTimeout(() => search.focus());
  focusSearch = false;
  return [head(data.tokens.length), search, themeSwitch(), list];
}
