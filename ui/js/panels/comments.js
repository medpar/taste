import { add, h, menu, toast } from '../dom.js';
import { record } from '../history.js';
import { handoff } from './handoff.js';
import { holderOf } from '../agent/at-work.js';
import { icon } from '../icons.js';
import { S, comment, counts, describe, emit, item, pageBySlug, select } from '../store.js';
import { STATUS, agentSaid, ago, focusComment, num, ordered, patch } from '../threads.js';
import { setListed } from './comment-keys.js';
import { liveTasks } from '../agent/tasks.js';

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
// The comment the filter last followed: closing it keeps the list where it is.
let followed = null;

function inScope(c, selSet) {
  if (scope === 'page') return item(c.item)?.page === S.page;
  if (scope === 'screen') return selSet.has(c.item);
  return true;
}

function matches(c, q) {
  if (!q) return true;
  if (c.body.toLowerCase().includes(q)) return true;
  const desc = describe(c.anchor);
  if (desc && desc.toLowerCase().includes(q)) return true;
  const title = item(c.item)?.title || c.item;
  if (title.toLowerCase().includes(q)) return true;
  for (const r of c.thread) if (r.text.toLowerCase().includes(q)) return true;
  return false;
}

function row(c, takenSet) {
  const said = agentSaid(c);
  const taken = c.status === 'open' && takenSet && takenSet.has(c.id);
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
        h('div.c-body', {}, c.body || (c.files?.length === 1 ? c.files[0].name : `${c.files?.length || 0} files`)),
        h('div.c-meta', {}, [describe(c.anchor) || 'The whole screen', c.files?.length && c.body ? `${c.files.length} file${c.files.length > 1 ? 's' : ''}` : '', ago(c.updated || c.created)].filter(Boolean).join(' · '), taken ? ` · with ${holderOf(c.id) || 'your agent'}` : said && c.status === 'addressed' ? [' · ', h('b', {}, 'agent replied')] : replies ? ` · ${replies} repl${replies > 1 ? 'ies' : 'y'}` : ''),
      ),
    ),
    quick,
  );
}

/** Groups in reading order, each headed by its screen; the page shows too when every page is listed. O(N). */
function groups(list, takenSet) {
  const byItem = new Map();
  for (const c of list) byItem.set(c.item, (byItem.get(c.item) || 0) + 1);
  const out = [];
  let last = null;
  const multiPage = S.pages.length > 1;
  for (const c of list) {
    if (c.item !== last) {
      last = c.item;
      const it = item(c.item);
      const pg = it && scope === 'all' && multiPage ? pageBySlug(it.page) : null;
      const n = byItem.get(c.item) || 0;
      out.push(h('button.c-group-head', { title: `taste/pages/${c.item}`, onclick: () => focusComment(c) }, h('span', {}, it ? it.title : c.item), pg ? h('small', {}, pg.title) : null, h('small', {}, String(n))));
    }
    out.push(row(c, takenSet));
  }
  return out;
}

/** Closes every listed comment waiting for review, in one step ⌘Z undoes. */
function closeAll(list) {
  const ids = list.map((c) => c.id);
  const run = async () => {
    await patch(ids, { status: 'closed' });
    record({ label: 'close comments', undo: () => patch(ids, { status: 'addressed' }), redo: () => patch(ids, { status: 'closed' }) });
    toast(`Closed ${ids.length} comments. ⌘Z undoes it.`);
  };
  return h('div.c-bulk', {}, h('span', {}, `${ids.length} changes to check`), h('button.btn.btn-line', { title: 'Close every comment listed here: the changes are right', onclick: run }, 'Close all'));
}

export function renderComments(el) {
  const selSet = scope === 'screen' ? new Set(S.sel) : null;
  const placed = scope === 'all' ? S.comments : S.comments.filter((c) => inScope(c, selSet));
  const k = counts(placed);
  const sel = comment(S.comment);
  // A newly selected comment is listed, even when the filter would hide it. Closing or
  // reopening the one already selected leaves the filter alone, so it drops out of the list.
  if (sel && sel.id !== followed && sel.status !== S.filter) S.filter = sel.status;
  followed = sel ? sel.id : null;
  const taken = S.agent?.taken && Date.now() - Date.parse(S.agent.taken.at) < 3600e3 ? S.agent.taken.ids : [];
  const takenRecent = new Set([...taken, ...liveTasks().flatMap((t) => t.comments || [])]);
  const sortedPlaced = ordered(placed);
  const scroller = h('div.side-scroll', {});
  const draw = () => {
    const qq = query.trim().toLowerCase();
    const now = sortedPlaced.filter((c) => c.status === S.filter && matches(c, qq));
    const frag = document.createDocumentFragment();
    const nodes = now.length
      ? [S.filter === 'addressed' && now.length > 1 ? closeAll(now) : null, ...groups(now, takenRecent)].filter(Boolean)
      : [h('div.empty', {}, ...(qq || scope !== 'all' ? [h('b', {}, 'No comment matches'), 'Clear the search or list every page.'] : [h('b', {}, EMPTY[S.filter][0]), EMPTY[S.filter][1]]))];
    for (const n of nodes) frag.append(n);
    scroller.replaceChildren(frag);
    setListed(now.map((c) => c.id));
    // Stepping with the arrow keys keeps the open comment in view.
    requestAnimationFrame(() => scroller.querySelector('.c-row.is-selected')?.scrollIntoView({ block: 'nearest' }));
  };
  let searchTimer = 0;
  const search = h('input.input', {
    type: 'search',
    placeholder: 'Find in comments',
    value: query,
    'aria-label': 'Find in comments',
    oninput: (e) => {
      query = e.target.value;
      if (sortedPlaced.length > 60) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(draw, 50);
      } else draw();
    },
    onkeydown: (e) => (e.stopPropagation(), e.key === 'Escape' && (clearTimeout(searchTimer), (query = ''), (e.target.value = ''), draw(), e.target.blur())),
  });
  search.dataset.redraw = '1';
  const pickScope = (e) => menu(e.currentTarget, Object.entries(SCOPE).map(([id, label]) => ({ label: `${scope === id ? '✓ ' : ''}${label}`, disabled: id === 'screen' && !S.sel.length, run: () => ((scope = id), emit('panel')) })));
  const openIds = [];
  for (const c of sortedPlaced) if (c.status === 'open') openIds.push(c.id);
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
    handoff(openIds),
  );
  draw();
}
