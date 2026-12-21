import { h, toast } from '../dom.js';
import { S, comment, emit, select } from '../store.js';
import { agentSaid, askedAt, focusComment, num, patch, unbullet } from '../threads.js';
import { openCompare } from '../canvas/compare.js';
import { focusReply } from '../canvas/thread.js';

/**
 * Review: walk the comments your agent addressed, one keystroke each. The
 * thread on the canvas shows the comment and its decisions; the right panel
 * is the queue. Addressed comments come first; open ones follow, so stale
 * ones can be closed too.
 */

export function startReview() {
  const of = (status) => S.comments.filter((c) => c.status === status).map((c) => c.id);
  const queue = [...of('addressed'), ...of('open')];
  if (!queue.length) return toast('Nothing to review. Comments show up here once you add some.');
  S.review = { queue, i: 0, first: new Set(of('addressed')), decided: new Set() };
  document.getElementById('app').classList.remove('no-right');
  go(0);
}

export function stopReview() {
  if (!S.review) return false;
  S.review = null;
  select(S.sel);
  emit('review');
  return true;
}

const current = () => comment(S.review.queue[S.review.i]);

function go(i) {
  const r = S.review;
  r.i = Math.max(0, Math.min(r.queue.length - 1, i));
  const c = current();
  if (c) focusComment(c);
  emit('review');
}

/** After a decision, moves to the next comment still waiting. Leaves the review when none is. */
function advance() {
  const r = S.review;
  if (!r) return;
  const waiting = (id) => comment(id)?.status === 'addressed';
  const order = [...r.queue.slice(r.i + 1), ...r.queue.slice(0, r.i)];
  const next = order.find(waiting) ?? r.queue.slice(r.i + 1).find((id) => comment(id)?.status === 'open');
  if (next == null) {
    stopReview();
    return toast('Review done');
  }
  go(r.queue.indexOf(next));
}

async function decide(ids, body) {
  // A focused field would hold back the redraw of the panel.
  if (document.getElementById('right').contains(document.activeElement)) document.activeElement.blur();
  await patch(ids, body);
  for (const id of ids) S.review?.decided.add(id);
  advance();
}

const accept = () => decide([current().id], { status: 'closed' });
const compare = (c) => c && openCompare(c.item, { since: askedAt(c) });

/** Whether a comment is the one the review is on. The thread on the canvas then decides for the review. */
export const reviewing = (id) => !!S.review && current()?.id === id;
export const reviewStep = (dir) => S.review && go(S.review.i + dir);

/** Moves the review to a comment in its queue. False when there is no review or the comment is not in it. */
export function reviewTo(id) {
  const i = S.review ? S.review.queue.indexOf(id) : -1;
  if (i < 0) return false;
  go(i);
  return true;
}

/** A decision from the thread on the canvas: close, or reopen with a note. Then on to the next. */
export function decideCurrent(status, note = '', { files, refs } = {}) {
  const text = note.trim();
  return decide([current().id], { status, ...(text ? { reply: text } : {}), ...(files ? { files } : {}), ...(refs ? { refs } : {}) });
}

/** Keys while a review is running. Returns true when the key was used. */
export function reviewKey(e) {
  if (!S.review || e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Enter' || k === 'e') accept();
  else if (k === 'r') focusReply(true);
  else if (k === 'j' || k === 'ArrowDown' || k === 'ArrowRight') go(S.review.i + 1);
  else if (k === 'k' || k === 'ArrowUp' || k === 'ArrowLeft') go(S.review.i - 1);
  else if (k === 'Escape') stopReview();
  else if (k === 'b') compare(current());
  else return false;
  return true;
}

const STATE = { closed: 'Closed', open: 'Reopened' };

function row(q, i, r) {
  const said = agentSaid(q);
  const first = (t) => unbullet(t.split('\n').find((l) => l.trim()) || '');
  return h(
    'button.q-row',
    { class: i === r.i ? 'is-current' : '', 'aria-current': i === r.i ? 'true' : null, onclick: () => go(i) },
    num(q),
    h('span.q-text', {}, h('span.q-body', {}, first(q.body)), said ? h('span.q-reply', {}, first(said.text)) : null),
    q.status !== 'addressed' && r.decided.has(q.id) ? h('span.q-state', { class: `is-${q.status}` }, STATE[q.status]) : null,
  );
}

export function renderReview() {
  const r = S.review;
  r.queue = r.queue.filter((id) => comment(id));
  if (!r.queue.length) {
    S.review = null;
    setTimeout(() => emit('review'));
    return h('div.review');
  }
  r.i = Math.min(r.i, r.queue.length - 1);
  const rows = r.queue.map((id, i) => [comment(id), i]);
  const waiting = rows.filter(([q]) => q.status === 'addressed');
  const toReview = rows.filter(([q]) => r.first.has(q.id));
  const open = rows.filter(([q]) => !r.first.has(q.id));
  const section = (title, list) => (list.length ? [h('div.c-group-head', {}, h('span', {}, title), h('small', {}, String(list.length))), list.map(([q, i]) => row(q, i, r))] : null);
  // Stepping keeps the current comment in view in the list.
  requestAnimationFrame(() => document.querySelector('.review .q-row.is-current')?.scrollIntoView({ block: 'nearest' }));
  return h(
    'div.review',
    {},
    h(
      'div.review-head',
      {},
      h('div', {}, h('b', {}, 'Review'), h('span', {}, waiting.length ? `${waiting.length} left to review` : 'All reviewed')),
      h('button.btn', { onclick: stopReview, title: 'Esc' }, 'Done'),
    ),
    h('div.side-scroll', {}, section('Your agent changed', toReview), section('Still open', open)),
    h(
      'div.panel-foot.review-foot',
      {},
      h(
        'dl.review-keys',
        {},
        [
          [['↵'], 'Close'],
          [['R'], 'Reopen with a note'],
          [['B'], 'Before and after'],
          [['↓', '↑'], 'Next, previous (J K)'],
        ].map(([keys, what]) => [h('dt', {}, keys.map((k) => h('kbd', {}, k))), h('dd', {}, what)]),
      ),
      waiting.length > 1 ? h('button.btn.btn-line', { onclick: () => decide(waiting.map(([q]) => q.id), { status: 'closed' }) }, `Close all ${waiting.length}`) : null,
    ),
  );
}
