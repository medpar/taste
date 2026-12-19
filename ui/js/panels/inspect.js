import { canEdit } from '../cloud.js';
import { api, load } from '../api.js';
import { openCompare } from '../canvas/compare.js';
import { keepVariant, showVariants, variantsOf, variationsDialog } from '../canvas/variants.js';
import { add, attempt, copy, h, menu } from '../dom.js';
import { icon } from '../icons.js';
import { record } from '../history.js';
import { S, describe, isFrame, item, select, setPanel } from '../store.js';
import { align, distribute, duplicate, remove, renameTo, setBoxes } from '../canvas/actions.js';
import { checkLive, forkLive } from '../canvas/commands.js';
import { copyCss, copyHtml, editPickedText } from '../canvas/edit.js';
import { copyPng, exportItems } from '../canvas/exporting.js';
import { NOTE_COLORS } from '../canvas/items.js';
import { contentHeight } from '../canvas/stage.js';
import { interact } from '../canvas/view.js';
import { styleBlock } from './style.js';

/** What is selected: its file, its size, what can be done with it, and the element picked inside it. */

const WIDTHS = [390, 768, 1024, 1280, 1440];
const KIND = { html: 'Draft, HTML', jsx: 'Draft, JSX', live: 'Live screen', note: 'Note', image: 'Reference image' };

const layout = (it, box) => setBoxes([it], [box], box.color ? 'colour' : 'resize');

const line = (label, ...value) => h('div.i-line', {}, h('span', {}, label), h('span.i-value', {}, value));

function itemBlock(it) {
  const path = `taste/pages/${it.id}`;
  const name = h('input.input', { value: it.title, 'aria-label': 'Name', spellcheck: false });
  name.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && name.blur()));
  name.addEventListener('change', async () => {
    const title = name.value.trim();
    if (!title || title === it.title) return;
    const id = await renameTo(it, title);
    if (!id) return;
    await load().catch(() => {});
    select([id]);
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
    variantLine(it),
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
      isFrame(it) ? h('button.btn.btn-solid', { onclick: () => interact(it.id), title: 'Scroll, hover and click through the screen as in a browser  P' }, icon('play', 12), 'Preview') : null,
      it.kind === 'live' ? h('button.btn.btn-line', { onclick: () => forkLive(it), title: 'Copy this screen into an editable HTML draft' }, 'Fork to draft') : null,
      it.kind === 'live' ? h('button.btn.btn-line', { onclick: () => checkLive(it) }, 'Check for changes') : null,
      it.kind === 'live' && tall && Math.abs(tall - it.h) > 8 ? h('button.btn.btn-line', { onclick: () => layout(it, { h: tall }) }, 'Fit height') : null,
      h('button.btn.btn-line', { onclick: () => duplicate([it.id]) }, 'Duplicate'),
      it.kind === 'html' || it.kind === 'jsx' ? h('button.btn.btn-line', { onclick: () => openCompare(it.id), title: 'Compare with earlier versions  ⇧H' }, 'History') : null,
      it.kind === 'html' || it.kind === 'jsx' ? h('button.btn.btn-line', { onclick: () => variationsDialog(it.id), title: 'Try other directions side by side  ⇧V' }, 'Variations') : null,
      isFrame(it) ? h('button.btn.btn-line', { onclick: () => copyPng(it.id), title: 'Copy as PNG  ⇧⌘C' }, 'Copy PNG') : null,
      isFrame(it) ? h('button.btn.btn-line', { onclick: () => exportItems([it.id]), title: 'Save a PNG in ~/Downloads/Taste  ⇧⌘E' }, 'Export') : null,
      h('button.btn.btn-line', { onclick: () => attempt(() => api('POST', '/api/reveal', { id: it.id })) }, 'Show in Finder'),
      h('button.btn.btn-danger', { onclick: () => remove([it.id]) }, 'Delete'),
    ),
  );
}

/** While an element is picked, the screen shrinks to one line: its name, its kind, and a way back to it. */
function screenLine(it) {
  return h(
    'div.i-screen',
    {},
    icon('frame', 14),
    h('button.i-screen-name', { title: 'Select the screen  Esc', onclick: () => select([it.id]) }, it.title),
    h('span.i-screen-kind', {}, KIND[it.kind]),
  );
}

/** Where the comment box of the picked element is, so a menu or a key can put the cursor in it. */

/** Where a variant comes from, with Keep; or how many variants a screen has. */
function variantLine(it) {
  if (it.variantOf) {
    const of = item(it.variantOf);
    return h(
      'div.i-variant',
      {},
      h('p', {}, 'A variant of ', h('button.link', { onclick: () => showVariants(it.variantOf) }, of?.title || it.variantOf), '.'),
      h('button.btn.btn-solid', { onclick: () => keepVariant(it.id), title: 'It replaces the original; the other variants go to the trash' }, 'Keep this one'),
    );
  }
  const n = variantsOf(it.id).length;
  return n ? h('div.i-line', {}, h('span', {}, 'Variants'), h('button.link', { onclick: () => showVariants(it.id) }, `${n}, below it`)) : null;
}

export function focusComment() {
  setPanel('inspect');
  requestAnimationFrame(() => document.querySelector('.i-comment')?.focus());
}

function elementBlock(it, el) {
  const a = el.anchor;
  const where = `taste/pages/${it.id}${a.line ? ':' + a.line : ''}`;
  const text = h('textarea.textarea.i-comment', { rows: 2, placeholder: 'Comment on this element', 'aria-label': 'Comment on this element' });
  const send = async () => {
    const body = text.value.trim();
    if (!body) return text.focus();
    const anchor = { ...a, rect: el.rect };
    const c = await attempt(() => api('POST', '/api/comments', { item: it.id, anchor, body }));
    if (!c) return;
    record({ label: 'comment', undo: () => api('DELETE', '/api/comments', { ids: [c.id] }), redo: () => api('POST', '/api/comments', { item: it.id, anchor, body }) });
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
  const editableText = canEdit() && (it.kind === 'html' || it.kind === 'jsx') && el.node?.text != null;
  return [
    h(
      'div.i-block',
      {},
      h('div.i-title', {}, h('b', {}, el.node?.name || describe(a)), h('span', {}, `${el.rect[2]} × ${el.rect[3]}`)),
      h('button.i-path.mono', { title: 'Copy location', onclick: () => copy(where, 'Location copied') }, where),
      a.component ? line('Component', a.component) : null,
      text,
      h(
        'div.i-actions',
        {},
        h('button.btn.btn-solid', { onclick: send }, 'Add comment'),
        editableText ? h('button.btn.btn-line', { onclick: editPickedText, title: 'Retype it on the canvas  ↵' }, 'Edit text') : null,
        h(
          'button.btn.btn-line',
          {
            'aria-haspopup': 'menu',
            onclick: (e) =>
              menu(e.currentTarget, [
                { label: 'Copy as PNG', kbd: '⇧⌘C', run: () => copyPng(it.id, a.selector) },
                { label: 'Copy HTML', kbd: '⌘C', run: copyHtml },
                { label: 'Copy CSS', run: copyCss },
              ]),
          },
          'Copy',
          icon('down', 12),
        ),
      ),
      h('p.i-keys', {}, 'Tab steps through siblings, ↵ goes in, Esc goes out.'),
    ),
    styleBlock(it, el),
  ];
}

export function renderInspect(el) {
  const list = S.sel.map(item).filter(Boolean);
  const scroll = h('div.side-scroll');
  add(el, scroll);
  if (!list.length) {
    return add(scroll, h('div.empty', {}, h('b', {}, 'Nothing selected'), 'Click a screen to see its file and size. Click it again to pick an element inside it.'));
  }
  if (list.length > 1) {
    const ids = list.map((i) => i.id);
    const frames = list.filter(isFrame).map((i) => i.id);
    const tool = ([ic, title, run]) => h('button.icon-btn', { title, 'aria-label': title.split('  ')[0], onclick: run }, icon(ic));
    return add(
      scroll,
      h(
        'div.i-block',
        {},
        h('b', {}, `${list.length} items selected`),
        h(
          'div.i-align',
          { role: 'toolbar', 'aria-label': 'Align and distribute' },
          [
            ['align-left', 'Align left  ⌥A', () => align('left')],
            ['align-hcenter', 'Align centres  ⌥H', () => align('hcenter')],
            ['align-right', 'Align right  ⌥D', () => align('right')],
            ['align-top', 'Align top  ⌥W', () => align('top')],
            ['align-vcenter', 'Align middles  ⌥V', () => align('vcenter')],
            ['align-bottom', 'Align bottom  ⌥S', () => align('bottom')],
          ].map(tool),
          list.length > 2 ? [['distribute-x', 'Distribute horizontally  ⌃⌥H', () => distribute('x')], ['distribute-y', 'Distribute vertically  ⌃⌥V', () => distribute('y')]].map(tool) : null,
        ),
        h(
          'div.i-actions',
          {},
          h('button.btn.btn-line', { onclick: () => duplicate(ids) }, 'Duplicate'),
          frames.length ? h('button.btn.btn-line', { onclick: () => exportItems(frames) }, 'Export PNGs') : null,
          frames.length > 1 ? h('button.btn.btn-line', { onclick: () => exportItems(frames, { format: 'pdf' }) }, 'Export PDF') : null,
          h('button.btn.btn-danger', { onclick: () => remove(ids) }, 'Delete all'),
        ),
      ),
    );
  }
  const it = list[0];
  if (S.element?.item === it.id) return add(scroll, screenLine(it), elementBlock(it, S.element));
  add(scroll, itemBlock(it));
  if (isFrame(it)) add(scroll, h('div.empty', {}, 'Click the screen again to pick an element and see its styles.'));
}
