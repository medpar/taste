import { api } from '../../api.js';
import { attempt, copy, dialog, h, toast } from '../../dom.js';
import { refresh, tokenData } from './model.js';

/** Bringing tokens in from CSS or token JSON, and writing them out in the formats other tools read. */

const FORMAT = { css: 'CSS', tailwind: 'Tailwind', dtcg: 'DTCG', 'design-md': 'DESIGN.md', json: 'JSON' };

export function importDialog() {
  let mode = 'merge';
  let hint = '';
  const text = h('textarea.textarea.mono', { rows: 12, placeholder: ':root {\n  --color-text: #1a1c1f;\n}\n\nor token JSON: W3C DTCG, Tokens Studio, or a list of {name, value}', 'aria-label': 'Tokens to import', spellcheck: false });
  text.addEventListener('keydown', (e) => e.stopPropagation());
  const set = h('input.input', { value: tokenData()?.sets[0] || 'tokens', 'aria-label': 'Set name', spellcheck: false, style: { width: '140px' } });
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

export function exportDialog() {
  let format = 'css';
  const pre = h('pre.mono');
  const where = h('p');
  const formats = h('div.seg', { role: 'group', 'aria-label': 'Format' });
  const draw = async () => {
    formats.replaceChildren(...(tokenData()?.formats || Object.keys(FORMAT)).map((f) => h('button', { 'aria-pressed': String(format === f), onclick: () => ((format = f), draw()) }, FORMAT[f] || f)));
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
