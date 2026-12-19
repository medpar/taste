import { api, load } from '../api.js';
import { add, attempt, copy, h, toast } from '../dom.js';
import { S, describe, isFrame, item, select, setPanel } from '../store.js';
import { NOTE_COLORS } from '../canvas/items.js';
import { contentHeight } from '../canvas/stage.js';
import { interact } from '../canvas/view.js';

/** What is selected: its file, its size, what can be done with it, and the element picked inside it. */

const WIDTHS = [390, 768, 1024, 1280, 1440];
const KIND = { html: 'Draft, HTML', jsx: 'Draft, JSX', live: 'Live screen', note: 'Note', image: 'Reference image' };

const layout = (it, box) => attempt(() => api('PUT', '/api/layout', { page: it.page, patch: { [it.file]: box } })).then(() => load().catch(() => {}));

export async function remove(ids) {
  if (!ids.length) return;
  if (!(await attempt(() => api('DELETE', '/api/items', { ids })))) return;
  select([]);
  await load().catch(() => {});
  toast(ids.length === 1 ? 'Moved to taste/.cache/trash' : `${ids.length} items moved to taste/.cache/trash`);
}

export async function duplicate(id) {
  const r = await attempt(() => api('PATCH', '/api/items', { id, duplicate: true }));
  if (!r) return;
  await load().catch(() => {});
  select([r.id]);
}

async function fork(it) {
  toast('Capturing the screen as a draft');
  const r = await attempt(() => api('POST', '/api/fork', { id: it.id }));
  if (!r) return;
  await load().catch(() => {});
  if (r.id) select([r.id]);
  toast('Draft created next to the live screen');
}

async function check(it) {
  const r = await attempt(() => api('POST', '/api/sync', { ids: [it.id] }));
  const x = r?.results[0];
  if (x) toast(x.status === 'error' ? x.error : x.status === 'changed' ? 'This screen changed since the last sync' : 'No change since the last sync', { error: x.status === 'error' });
}

const line = (label, ...value) => h('div.i-line', {}, h('span', {}, label), h('span.i-value', {}, value));

function itemBlock(it) {
  const path = `taste/pages/${it.id}`;
  const name = h('input.input', { value: it.title, 'aria-label': 'Name', spellcheck: false });
  name.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && name.blur()));
  name.addEventListener('change', async () => {
    const title = name.value.trim();
    if (!title || title === it.title) return;
    const r = await attempt(() => api('PATCH', '/api/items', { id: it.id, title }));
    if (!r) return;
    await load().catch(() => {});
    select([r.id]);
  });
  const width = h('input.input', { type: 'number', value: it.w, min: 240, max: 3840, 'aria-label': 'Width', style: { width: '76px' } });
  width.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && width.blur()));
  width.addEventListener('change', () => +width.value >= 240 && layout(it, { w: +width.value }));
  const tall = contentHeight(it.id);

  return h(
    'div.i-block',
    {},
    name,
    h('button.i-path.mono', { title: 'Copy path', onclick: () => copy(path, 'Path copied') }, path),
    line('Kind', KIND[it.kind]),
    it.kind === 'live' ? line('Shows', it.url || `${it.source ? it.source + ' ' : ''}${it.route || '/'}`) : null,
    isFrame(it)
      ? [
          h('div.i-line', {}, h('span', {}, 'Width'), h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, width, h('span.i-value', { style: { color: 'var(--ink-3)' } }, `${it.h} tall`))),
          h(
            'div.seg',
            { role: 'group', 'aria-label': 'Width presets', style: { alignSelf: 'start' } },
            WIDTHS.map((w) => h('button', { 'aria-pressed': String(it.w === w), onclick: () => layout(it, { w }) }, String(w))),
          ),
        ]
      : null,
    it.kind === 'note'
      ? h(
          'div.i-line',
          {},
          h('span', {}, 'Colour'),
          h(
            'div.swatches',
            {},
            Object.entries(NOTE_COLORS).map(([id, hex]) => h('button', { title: id, 'aria-label': id, 'aria-pressed': String((it.color || 'yellow') === id), style: { background: hex }, onclick: () => layout(it, { color: id }) })),
          ),
        )
      : null,
    h(
      'div.i-actions',
      {},
      isFrame(it) ? h('button.btn.btn-line', { onclick: () => interact(it.id), title: 'Scroll and click inside the screen  Enter' }, 'Use screen') : null,
      it.kind === 'live' ? h('button.btn.btn-line', { onclick: () => fork(it), title: 'Copy this screen into an editable HTML draft' }, 'Fork to draft') : null,
      it.kind === 'live' ? h('button.btn.btn-line', { onclick: () => check(it) }, 'Check for changes') : null,
      it.kind === 'live' && tall && Math.abs(tall - it.h) > 8 ? h('button.btn.btn-line', { onclick: () => layout(it, { h: tall }) }, 'Fit height') : null,
      h('button.btn.btn-line', { onclick: () => duplicate(it.id) }, 'Duplicate'),
      h('button.btn.btn-line', { onclick: () => attempt(() => api('POST', '/api/reveal', { id: it.id })) }, 'Show in Finder'),
      h('button.btn.btn-danger', { onclick: () => remove([it.id]) }, 'Delete'),
    ),
  );
}

function elementBlock(it, el) {
  const a = el.anchor;
  const where = `taste/pages/${it.id}${a.line ? ':' + a.line : ''}`;
  const text = h('textarea.textarea', { rows: 2, placeholder: 'Comment on this element', 'aria-label': 'Comment on this element' });
  const send = async () => {
    const body = text.value.trim();
    if (!body) return text.focus();
    const c = await attempt(() => api('POST', '/api/comments', { item: it.id, anchor: { ...a, rect: el.rect }, body }));
    if (!c) return;
    text.value = '';
    text.blur();
    await load().catch(() => {});
    select([it.id], { comment: c.id });
    setPanel('comments');
  };
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape') text.blur();
  });
  return h(
    'div.i-block',
    {},
    h('b', {}, describe(a)),
    h('button.i-path.mono', { title: 'Copy location', onclick: () => copy(where, 'Location copied') }, where),
    a.component ? line('Component', a.component) : null,
    a.classes ? line('Classes', h('span.mono', { title: a.classes }, a.classes)) : null,
    line('Size', `${el.rect[2]} × ${el.rect[3]}`),
    el.styles && Object.keys(el.styles).length
      ? h(
          'dl.i-styles.mono',
          {},
          Object.entries(el.styles).flatMap(([k, v]) => [h('dt', {}, k), h('dd', { title: v }, v)]),
        )
      : null,
    text,
    h('div.i-actions', {}, h('button.btn.btn-solid', { onclick: send }, 'Add comment')),
  );
}

export function renderInspect(el) {
  const list = S.sel.map(item).filter(Boolean);
  const scroll = h('div.side-scroll');
  add(el, scroll);
  if (!list.length) {
    return add(scroll, h('div.empty', {}, h('b', {}, 'Nothing selected'), 'Click a screen to see its file and size. Click it again to pick an element inside it.'));
  }
  if (list.length > 1) {
    return add(scroll, h('div.i-block', {}, h('b', {}, `${list.length} items selected`), h('div.i-actions', {}, h('button.btn.btn-danger', { onclick: () => remove(list.map((i) => i.id)) }, 'Delete all'))));
  }
  const it = list[0];
  add(scroll, itemBlock(it));
  if (S.element?.item === it.id) add(scroll, elementBlock(it, S.element));
  else if (isFrame(it)) add(scroll, h('div.empty', {}, 'Click the screen again to pick an element and see its styles.'));
}
