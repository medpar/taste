import { api, load } from '../api.js';
import { add, attempt, copy, h } from '../dom.js';
import { S, counts, describe, emit, item, select, setPage } from '../store.js';
import { revealComment } from '../canvas/stage.js';

/** The list of comments, their threads, and the hand-off to an agent. */

const FILTERS = [
  ['open', 'Open'],
  ['addressed', 'To review'],
  ['closed', 'Closed'],
];
const WHO = { you: 'You', agent: 'Agent' };
const EMPTY = {
  open: ['No open comments', 'Press C, then click anything on a screen to say what should change.'],
  addressed: ['Nothing to review', 'Comments land here once your agent has made the change.'],
  closed: ['No closed comments', 'Comments you accept in a review are kept here.'],
};

export const patch = (ids, body) => attempt(() => api('PATCH', '/api/comments', { ids, ...body })).then((r) => r && load().catch(() => {}));

/** Selects a comment and shows the element it is about, on whatever page that is. */
export function focusComment(c) {
  const it = item(c.item);
  if (it && it.page !== S.page) setPage(it.page);
  select(it ? [it.id] : [], { comment: c.id });
  if (it) revealComment(c);
}

export const where = (c) => {
  const it = item(c.item);
  const el = describe(c.anchor);
  return `${it ? it.title : c.item}${el ? ' / ' + el : ''}`;
};

export function thread(c) {
  if (!c.thread.length) return null;
  return h(
    'div.c-thread',
    {},
    c.thread.map((r) => h('div.c-reply', { class: r.by === 'you' ? '' : 'by-agent' }, h('b', {}, WHO[r.by] || r.by), r.text)),
  );
}

function actions(c) {
  const text = h('textarea.textarea', { rows: 2, placeholder: 'Reply', 'aria-label': 'Reply' });
  const send = (status) => {
    const reply = text.value.trim();
    text.value = '';
    text.blur();
    return patch([c.id], { ...(reply ? { reply } : {}), ...(status ? { status } : {}) });
  };
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (text.value.trim()) send();
    } else if (e.key === 'Escape') text.blur();
  });
  const remove = () => attempt(() => api('DELETE', '/api/comments', { ids: [c.id] })).then(() => load().catch(() => {}));
  return h(
    'div.c-actions',
    { onclick: (e) => e.stopPropagation() },
    text,
    c.status !== 'closed' ? h('button.btn.btn-line', { onclick: () => send('closed') }, 'Close') : null,
    c.status !== 'open' ? h('button.btn.btn-line', { onclick: () => send('open') }, 'Reopen') : null,
    h('button.btn.btn-danger', { onclick: remove }, 'Delete'),
  );
}

function row(c) {
  const on = S.comment === c.id;
  return h(
    'div.c-row',
    {
      class: on ? 'is-selected' : '',
      role: 'button',
      tabIndex: 0,
      onclick: () => focusComment(c),
      onkeydown: (e) => e.key === 'Enter' && e.target === e.currentTarget && focusComment(c),
    },
    h('span.c-num', { class: `is-${c.status}` }, String(c.n)),
    h('div', {}, h('div.c-body', {}, c.body), h('div.c-meta', {}, where(c)), on ? [thread(c), actions(c)] : null),
  );
}

async function copyPrompt() {
  const r = await attempt(() => api('GET', '/api/prompt'));
  if (r) copy(r.text, 'Prompt copied. Paste it into your agent.');
}

export function renderComments(el) {
  const k = counts();
  const sel = S.comments.find((c) => c.id === S.comment);
  // A selected comment is always listed, even when the filter would hide it.
  if (sel && sel.status !== S.filter) S.filter = sel.status;
  const list = S.comments.filter((c) => c.status === S.filter);
  add(
    el,
    h(
      'div.panel-tools',
      {},
      h(
        'div.seg',
        { role: 'group', 'aria-label': 'Filter comments' },
        FILTERS.map(([id, label]) =>
          h(
            'button',
            {
              'aria-pressed': String(S.filter === id),
              onclick: () => {
                S.filter = id;
                if (S.comment) select(S.sel);
                else emit('panel');
              },
            },
            label,
            h('span.count', {}, String(k[id])),
          ),
        ),
      ),
    ),
    h('div.side-scroll', {}, list.length ? list.map(row) : h('div.empty', {}, h('b', {}, EMPTY[S.filter][0]), EMPTY[S.filter][1])),
    h(
      'div.panel-foot',
      {},
      h('button.btn.btn-solid', { onclick: copyPrompt, disabled: !k.open }, 'Copy prompt for your agent'),
      h('p', {}, k.open ? `Tells it to read and fix the ${k.open} open comment${k.open > 1 ? 's' : ''}.` : 'Agents connected over MCP or the CLI read comments on their own.'),
    ),
  );
}
