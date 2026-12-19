import { h, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S, comment, emit } from '../store.js';
import { askedAt, focusComment, messages, patch, where } from '../threads.js';
import { openCompare } from '../canvas/compare.js';

/**
 * Batch review: walk the comments an agent addressed, one keystroke each.
 * Addressed comments come first; open ones follow so stale ones can be closed too.
 */

const LABEL = { open: 'Open, not addressed yet', addressed: 'Addressed', closed: 'Closed' };
let reopening = false;

export function startReview() {
  const of = (status) => S.comments.filter((c) => c.status === status).map((c) => c.id);
  const queue = [...of('addressed'), ...of('open')];
  if (!queue.length) return toast('Nothing to review. Comments show up here once you add some.');
  S.review = { queue, i: 0, picked: new Set() };
  document.getElementById('app').classList.remove('no-right');
  go(0);
}

export function stopReview() {
  if (!S.review) return false;
  S.review = null;
  reopening = false;
  emit('review');
  return true;
}

const current = () => comment(S.review.queue[S.review.i]);

function go(i) {
  const r = S.review;
  r.i = Math.max(0, Math.min(r.queue.length - 1, i));
  reopening = false;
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
  for (const id of ids) S.review?.picked.delete(id);
  advance();
}

const accept = () => decide([current().id], { status: 'closed' });
const compare = (c) => c && openCompare(c.item, { since: askedAt(c) });

function reopen(note) {
  const text = note?.trim();
  return decide([current().id], { status: 'open', ...(text ? { reply: text } : {}) });
}

/** Keys while a review is running. Returns true when the key was used. */
export function reviewKey(e) {
  if (!S.review || e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Enter' || k === 'e') accept();
  else if (k === 'r') {
    reopening = true;
    emit('review');
  } else if (k === 'j' || k === 'ArrowDown' || k === 'ArrowRight') go(S.review.i + 1);
  else if (k === 'k' || k === 'ArrowUp' || k === 'ArrowLeft') go(S.review.i - 1);
  else if (k === 'Escape') stopReview();
  else if (k === 'b') compare(current());
  else return false;
  return true;
}

function card(c) {
  const note = h('textarea.textarea', { rows: 3, placeholder: 'What is still wrong?', 'aria-label': 'Note for the agent' });
  note.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      reopen(note.value);
    } else if (e.key === 'Escape') {
      reopening = false;
      note.blur();
      emit('review');
    }
  });
  if (reopening) setTimeout(() => note.focus());
  return h(
    'div.review-card',
    {},
    h('div.review-where', {}, h('span.c-num', { class: `is-${c.status}` }, String(c.n)), h('span', {}, where(c))),
    h('div.review-thread', {}, messages(c)),
    reopening
      ? h('div.c-actions', {}, note, h('button.btn.btn-solid', { onclick: () => reopen(note.value) }, 'Reopen with note'), h('button.btn', { onclick: () => ((reopening = false), emit('review')) }, 'Cancel'))
      : h(
          'div.c-actions',
          {},
          h('button.btn.btn-solid', { onclick: accept }, 'Close', h('kbd', {}, '↵')),
          h('button.btn.btn-line', { onclick: () => ((reopening = true), emit('review')) }, 'Reopen', h('kbd', {}, 'R')),
          c.status === 'addressed' ? h('button.btn.btn-line', { onclick: () => compare(c), title: 'The screen now and as it was when you asked' }, 'Before and after', h('kbd', {}, 'B')) : null,
        ),
    h('div.review-keys', {}, LABEL[c.status], '. ', h('kbd', {}, 'J'), ' ', h('kbd', {}, 'K'), ' to move, ', h('kbd', {}, 'Esc'), ' to leave.'),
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
  const c = current();
  const picked = [...r.picked].filter((id) => comment(id)?.status !== 'closed');
  const addressed = r.queue.filter((id) => comment(id).status === 'addressed');
  const bulk = picked.length ? picked : addressed;
  return h(
    'div.review',
    {},
    h(
      'div.review-head',
      {},
      h('b', {}, 'Review'),
      h('span', {}, `${r.i + 1} of ${r.queue.length}`),
      h(
        'span',
        { style: { display: 'flex', gap: '2px' } },
        h('button.icon-btn', { title: 'Previous  K', 'aria-label': 'Previous', onclick: () => go(r.i - 1) }, icon('prev')),
        h('button.icon-btn', { title: 'Next  J', 'aria-label': 'Next', onclick: () => go(r.i + 1) }, icon('next')),
        h('button.icon-btn', { title: 'Leave review  Esc', 'aria-label': 'Leave review', onclick: stopReview }, icon('close')),
      ),
    ),
    card(c),
    h(
      'div.side-scroll',
      {},
      r.queue.map((id, i) => {
        const q = comment(id);
        return h(
          'label.q-row',
          { class: i === r.i ? 'is-current' : '' },
          h('input', {
            type: 'checkbox',
            checked: r.picked.has(id),
            disabled: q.status === 'closed',
            'aria-label': `Select comment ${q.n}`,
            'data-redraw': '1',
            onchange: (e) => {
              e.target.checked ? r.picked.add(id) : r.picked.delete(id);
              emit('review');
            },
          }),
          h('span.c-num', { class: `is-${q.status}` }, String(q.n)),
          h(
            'span.q-text',
            {
              onclick: (e) => {
                e.preventDefault();
                go(i);
              },
            },
            q.body,
          ),
        );
      }),
    ),
    h(
      'div.panel-foot',
      {},
      h(
        'button.btn.btn-line',
        { disabled: !bulk.length, onclick: () => decide(bulk, { status: 'closed' }) },
        picked.length ? `Close ${picked.length} selected` : `Close all ${addressed.length} addressed`,
      ),
    ),
  );
}
