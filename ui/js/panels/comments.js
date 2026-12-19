import { add, h, menu } from '../dom.js';
import { handoff } from './handoff.js';
import { icon } from '../icons.js';
import { S, counts, describe, emit, item, select } from '../store.js';
import { STATUS, agentSaid, ago, focusComment, num, ordered, patch } from '../threads.js';

/**
 * The inbox: every comment, filtered by status, place and text, grouped by
 * the screen it is on. A click opens the comment's thread on the canvas.
 */

const EMPTY = {
  open: ['No open comments', 'Press C, then click anything on a screen to say what should change.'],
  addressed: ['Nothing to review', 'Comments land here once your agent has made the change.'],
  closed: ['No closed comments', 'Comments you close are kept here.'],
};
const SCOPE = { all: 'All pages', page: 'This page', screen: 'Selected screens' };

let query = '';
let scope = 'all';

function inScope(c) {
  if (scope === 'page') return item(c.item)?.page === S.page;
  if (scope === 'screen') return S.sel.includes(c.item);
  return true;
}

const matches = (c, q) => !q || [c.body, describe(c.anchor), item(c.item)?.title || c.item, ...c.thread.map((r) => r.text)].some((s) => s.toLowerCase().includes(q));

function row(c) {
  const said = agentSaid(c);
  const taken = c.status === 'open' && S.agent?.taken?.ids.includes(c.id) && Date.now() - Date.parse(S.agent.taken.at) < 3600e3;
  const replies = c.thread.length;
  // Close or reopen without opening the thread, as Paper's resolve button does.
  const closed = c.status === 'closed';
  const quick = h(
    'button.icon-btn.c-quick',
    {
      title: closed ? 'Reopen' : c.status === 'addressed' ? 'Close: the change is right' : 'Close',
      'aria-label': `${closed ? 'Reopen' : 'Close'} comment ${c.n}`,
      onclick: (e) => (e.stopPropagation(), patch([c.id], { status: closed ? 'open' : 'closed' })),
    },
    icon(closed ? 'rotate' : 'check', 14),
  );
  return h(
    'div.c-item',
    { class: S.comment === c.id ? 'is-selected' : '' },
    h(
      'button.c-row',
      { class: S.comment === c.id ? 'is-selected' : '', title: c.body, onclick: () => (S.comment === c.id ? select(S.sel) : focusComment(c)) },
      num(c),
      h(
        'div',
        {},
        h('div.c-body', {}, c.body),
        h('div.c-meta', {}, [describe(c.anchor) || 'The whole screen', ago(c.updated || c.created)].filter(Boolean).join(' · '), taken ? ' · with your agent' : said && c.status === 'addressed' ? [' · ', h('b', {}, 'agent replied')] : replies ? ` · ${replies} repl${replies > 1 ? 'ies' : 'y'}` : ''),
      ),
    ),
    quick,
  );
}

/** Groups in reading order, each headed by its screen; the page shows too when every page is listed. */
function groups(list) {
  const out = [];
  let last = null;
  for (const c of ordered(list)) {
    if (c.item !== last) {
      last = c.item;
      const it = item(c.item);
      const pg = it && scope === 'all' ? S.pages.find((p) => p.slug === it.page) : null;
      const n = list.filter((x) => x.item === c.item).length;
      out.push(h('button.c-group-head', { title: `taste/pages/${c.item}`, onclick: () => focusComment(c) }, h('span', {}, it ? it.title : c.item), pg && S.pages.length > 1 ? h('small', {}, pg.title) : null, h('small', {}, String(n))));
    }
    out.push(row(c));
  }
  return out;
}

export function renderComments(el) {
  const placed = S.comments.filter(inScope);
  const k = counts(placed);
  const sel = S.comments.find((c) => c.id === S.comment);
  // A selected comment is always listed, even when the filter would hide it.
  if (sel && sel.status !== S.filter) S.filter = sel.status;
  const scroller = h('div.side-scroll', {});
  const draw = () => {
    const qq = query.trim().toLowerCase();
    const now = placed.filter((c) => c.status === S.filter && matches(c, qq));
    scroller.replaceChildren(...(now.length ? groups(now) : [h('div.empty', {}, ...(qq || scope !== 'all' ? [h('b', {}, 'No comment matches'), 'Clear the search or list every page.'] : [h('b', {}, EMPTY[S.filter][0]), EMPTY[S.filter][1]]))]));
  };
  const search = h('input.input', {
    type: 'search',
    placeholder: 'Find in comments',
    value: query,
    'aria-label': 'Find in comments',
    oninput: (e) => ((query = e.target.value), draw()),
    onkeydown: (e) => (e.stopPropagation(), e.key === 'Escape' && ((query = ''), (e.target.value = ''), draw(), e.target.blur())),
  });
  search.dataset.redraw = '1';
  const pickScope = (e) => menu(e.currentTarget, Object.entries(SCOPE).map(([id, label]) => ({ label: `${scope === id ? '✓ ' : ''}${label}`, disabled: id === 'screen' && !S.sel.length, run: () => ((scope = id), emit('panel')) })));
  add(
    el,
    h(
      'div.panel-tools',
      {},
      h(
        'div.seg',
        { role: 'group', 'aria-label': 'Filter comments by status' },
        Object.entries(STATUS).map(([id, label]) =>
          h('button', { 'aria-pressed': String(S.filter === id), onclick: () => ((S.filter = id), S.comment ? select(S.sel) : emit('panel')) }, label, h('span.count', {}, String(k[id]))),
        ),
      ),
    ),
    h('div.c-tools', {}, search, h('button.btn.c-scope', { title: 'Which comments to list', onclick: pickScope }, h('span', {}, SCOPE[scope]), icon('down', 12))),
    scroller,
    handoff(ordered(placed.filter((c) => c.status === 'open')).map((c) => c.id)),
  );
  draw();
}
