import { api } from '../api.js';
import { add, attempt, copy, dialog, h, menu, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, on } from '../store.js';

/** The design system: every token by group, edited in place, with import, export and checks. */

const GROUP = { color: 'Colour', type: 'Type', space: 'Spacing', radius: 'Radius', shadow: 'Shadow', motion: 'Motion', other: 'Other' };
const FORMAT = { css: 'CSS', tailwind: 'Tailwind', dtcg: 'DTCG', 'design-md': 'DESIGN.md', json: 'JSON' };

let data = null; // {tokens, sets, findings, formats}
let loading = false;
let query = '';
let scope = ':root';
let only = null; // {label, names} when a check narrows the list

async function refresh() {
  if (loading) return;
  loading = true;
  const d = await attempt(() => api('GET', '/api/tokens'));
  loading = false;
  if (d) data = d;
  emit('tokens');
}

export function initTokens() {
  on('tokens-changed', refresh);
  on('state', () => data && S.tokenInfo && S.tokenInfo.version !== data.version && refresh());
}

/* ---------- values ---------- */

const valueOf = (t) => (scope === ':root' || scope === (t.scope || ':root') ? t.value : (t.scopes?.[scope] ?? ''));

/** Follows var(--other) so an alias can show the colour it points at. */
function resolve(value, depth = 0) {
  if (!value || depth > 6 || !value.includes('var(')) return value;
  return resolve(
    value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (_m, name, fallback) => {
      const t = data.tokens.find((x) => x.name === name);
      return (t && (valueOf(t) || t.value)) || fallback || 'transparent';
    }),
    depth + 1,
  );
}

const probe = document.createElement('canvas').getContext('2d');
/** `#rrggbb` when the browser reads the value as an opaque colour; otherwise null. */
function toHex(value) {
  probe.fillStyle = '#000001';
  probe.fillStyle = value;
  const out = probe.fillStyle;
  return /^#[0-9a-f]{6}$/.test(out) && (out !== '#000001' || /^#0{4}01$|rgb/.test(value)) ? out : null;
}

const save = (t, value) => attempt(() => api('PUT', '/api/tokens', { name: t.name, value, set: t.set, ...(scope !== ':root' ? { scope } : {}) }));

/* ---------- rows ---------- */

function swatch(t, input) {
  const value = resolve(valueOf(t) || t.value);
  if (t.group === 'color') {
    const chip = h('i', { style: { background: value } });
    const hex = toHex(value);
    if (!hex) return h('span.t-swatch', {}, chip);
    let timer = 0;
    const picker = h('input', {
      type: 'color',
      value: hex,
      'aria-label': `Pick ${t.name}`,
      'data-redraw': '1',
      oninput: () => {
        input.value = picker.value;
        chip.style.background = picker.value;
        clearTimeout(timer);
        timer = setTimeout(() => save(t, picker.value), 120);
      },
    });
    return h('label.t-swatch', {}, chip, picker);
  }
  if (t.group === 'radius') return h('span.t-swatch.is-plain', {}, h('i.t-radius', { style: { borderTopLeftRadius: value } }));
  if (t.group === 'space') return h('span.t-swatch.is-plain', {}, h('i.t-space', { style: { width: `min(16px, max(2px, ${/^[\d.]+(px|rem|em)$/.test(value) ? value : '8px'}))` } }));
  return h('span.t-swatch.is-plain');
}

function row(t, flagged) {
  const value = valueOf(t);
  const input = h('input.t-value.mono', { value, placeholder: scope === ':root' ? '' : t.value, spellcheck: false, 'aria-label': `Value of ${t.name}` });
  const commit = async () => {
    const next = input.value.trim();
    if (next === value || (!next && scope === ':root')) return (input.value = value);
    if (await save(t, next)) refresh();
    else input.value = value;
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') {
      input.value = value;
      input.blur();
    }
  });
  const more = (e) => {
    e.preventDefault();
    menu(e.currentTarget, [
      { label: `Copy var(${t.name})`, run: () => copy(`var(${t.name})`) },
      { label: 'Copy value', run: () => copy(valueOf(t) || t.value) },
      '-',
      { label: 'Delete token', run: () => attempt(() => api('DELETE', '/api/tokens', { name: t.name, set: t.set })).then(refresh) },
    ]);
  };
  return h(
    'div.t-row',
    { class: flagged ? 'is-flagged' : '', oncontextmenu: more },
    swatch(t, input),
    h('button.t-name.mono', { title: `${t.description ? t.description + '\n' : ''}Click for more`, onclick: more }, t.name.slice(2)),
    input,
  );
}

/* ---------- dialogs ---------- */

function addToken() {
  const name = h('input.input.mono', { placeholder: '--color-accent', 'aria-label': 'Name', spellcheck: false });
  const value = h('input.input.mono', { placeholder: '#2468f2', 'aria-label': 'Value', spellcheck: false });
  const d = dialog(
    'New token',
    name,
    value,
    h('div.dialog-actions', {}, h('button.btn', { onclick: () => d.close() }, 'Cancel'), h('button.btn.btn-solid', { onclick: create }, 'Add token')),
  );
  async function create() {
    const n = name.value.trim().replace(/^(?!--)/, '--');
    if (!(await attempt(() => api('PUT', '/api/tokens', { name: n, value: value.value.trim() })))) return;
    d.close();
    refresh();
  }
  for (const el of [name, value]) el.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && create()));
}

function importDialog() {
  let mode = 'merge';
  let hint = '';
  const text = h('textarea.textarea.mono', { rows: 12, placeholder: ':root {\n  --color-text: #1a1c1f;\n}\n\nor token JSON: W3C DTCG, Tokens Studio, or a list of {name, value}', 'aria-label': 'Tokens to import', spellcheck: false });
  text.addEventListener('keydown', (e) => e.stopPropagation());
  const set = h('input.input', { value: data?.sets[0] || 'tokens', 'aria-label': 'Set name', spellcheck: false, style: { width: '140px' } });
  set.addEventListener('keydown', (e) => e.stopPropagation());
  const file = h('input', {
    type: 'file',
    accept: '.css,.json,.scss,.md,text/css,application/json',
    hidden: true,
    onchange: async () => {
      const f = file.files[0];
      if (!f) return;
      hint = f.name;
      text.value = await f.text();
    },
  });
  const modes = h('div.seg', { role: 'group', 'aria-label': 'How to import' });
  const drawModes = () =>
    modes.replaceChildren(
      ...[
        ['merge', 'Merge into set'],
        ['replace', 'Replace set'],
      ].map(([id, label]) => h('button', { 'aria-pressed': String(mode === id), onclick: () => ((mode = id), drawModes()) }, label)),
    );
  drawModes();
  const d = dialog(
    'Import tokens',
    h('p', {}, 'Paste CSS custom properties or token JSON, or choose a file from your project.'),
    text,
    h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, set, modes, file),
    h(
      'div.dialog-actions',
      {},
      h('button.btn.btn-line', { onclick: () => file.click(), style: { marginRight: 'auto' } }, 'Choose file'),
      h('button.btn', { onclick: () => d.close() }, 'Cancel'),
      h('button.btn.btn-solid', { onclick: run }, 'Import'),
    ),
  );
  async function run() {
    const r = await attempt(() => api('POST', '/api/tokens/import', { text: text.value, set: set.value.trim() || 'tokens', mode, hint }));
    if (!r) return;
    d.close();
    toast(`${r.total} tokens in ${r.set}: ${r.added} new, ${r.updated} updated`);
    refresh();
  }
}

function exportDialog() {
  let format = 'css';
  const pre = h('pre.mono');
  const where = h('p');
  const formats = h('div.seg', { role: 'group', 'aria-label': 'Format' });
  const draw = async () => {
    formats.replaceChildren(...(data?.formats || Object.keys(FORMAT)).map((f) => h('button', { 'aria-pressed': String(format === f), onclick: () => ((format = f), draw()) }, FORMAT[f] || f)));
    const r = await attempt(() => api('GET', `/api/tokens/export?format=${format}`));
    if (!r) return;
    pre.textContent = r.text;
    where.textContent = `Saving writes ${r.file}.`;
  };
  const d = dialog(
    'Export tokens',
    formats,
    pre,
    where,
    h(
      'div.dialog-actions',
      {},
      h('button.btn', { onclick: () => d.close() }, 'Done'),
      h('button.btn.btn-line', { onclick: () => copy(pre.textContent) }, 'Copy'),
      h('button.btn.btn-solid', { onclick: async () => {
        const r = await attempt(() => api('POST', '/api/tokens/export', { format }));
        if (r) toast(`Saved ${r.file}`);
      } }, 'Save to project'),
    ),
  );
  draw();
}

/* ---------- panel ---------- */

export function renderTokens(el) {
  if (!data) {
    refresh();
    return add(el, h('div.empty', {}, 'Loading tokens'));
  }
  const scopes = [...new Set(data.tokens.flatMap((t) => Object.keys(t.scopes || {})))];
  if (scope !== ':root' && !scopes.includes(scope)) scope = ':root';
  const search = h('input.input', { type: 'search', placeholder: 'Find a token', value: query, 'aria-label': 'Find a token', spellcheck: false, 'data-redraw': '1' });
  const list = h('div.side-scroll');
  const flagged = new Set(data.findings.filter((f) => f.level === 'warn').flatMap((f) => f.tokens));

  const draw = () => {
    const q = query.trim().toLowerCase();
    const shown = data.tokens.filter((t) => (!only || only.names.has(t.name)) && (!q || t.name.toLowerCase().includes(q) || valueOf(t).toLowerCase().includes(q)));
    const groups = Object.keys(GROUP)
      .map((g) => [g, shown.filter((t) => t.group === g)])
      .filter(([, items]) => items.length);
    list.replaceChildren(
      ...(only ? [h('button.btn', { style: { margin: '6px 8px 0' }, onclick: () => ((only = null), emit('tokens')) }, icon('close'), only.label)] : []),
      ...(groups.length
        ? groups.map(([g, items]) => h('section.t-group', {}, h('div.t-group-head', {}, GROUP[g], h('span', {}, String(items.length))), items.map((t) => row(t, flagged.has(t.name)))))
        : [h('div.empty', {}, data.tokens.length ? 'No token matches.' : [h('b', {}, 'No tokens yet'), 'Import the CSS variables or token JSON your project already has, or add the first one here.'])]),
    );
  };
  search.addEventListener('input', () => {
    query = search.value;
    draw();
  });
  search.addEventListener('keydown', (e) => e.stopPropagation());
  draw();

  add(
    el,
    h(
      'div.panel-tools',
      {},
      search,
      h('button.icon-btn', { title: 'New token', 'aria-label': 'New token', onclick: addToken }, icon('plus')),
    ),
    scopes.length
      ? h(
          'div.panel-tools',
          { style: { paddingTop: 0 } },
          h(
            'div.seg',
            { role: 'group', 'aria-label': 'Theme' },
            [':root', ...scopes].map((s) => h('button', { title: s, 'aria-pressed': String(scope === s), onclick: () => ((scope = s), emit('tokens')) }, s === ':root' ? 'Base' : s.replace(/^[.:]|^@media\s*/g, '').slice(0, 18))),
          ),
        )
      : null,
    list,
    data.findings.length
      ? h(
          'div.findings',
          {},
          h('div.t-group-head', {}, 'Checks', h('span', {}, String(data.findings.length))),
          data.findings.map((f) =>
            h(
              'button.finding',
              { class: f.level === 'warn' ? 'is-warn' : '', onclick: () => ((only = { label: `${f.tokens.length} tokens from a check`, names: new Set(f.tokens) }), emit('tokens')) },
              h('span', {}, f.message, f.where ? h('small', {}, f.where.slice(0, 3).join('  ')) : null),
            ),
          ),
        )
      : null,
    h(
      'div.panel-foot',
      { style: { display: 'flex', gap: '8px' } },
      h('button.btn.btn-line', { onclick: importDialog }, 'Import'),
      h('button.btn.btn-line', { onclick: exportDialog, disabled: !data.tokens.length }, 'Export'),
    ),
  );
}
