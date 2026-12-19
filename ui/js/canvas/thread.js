import { copy, h, menu } from '../dom.js';
import { icon } from '../icons.js';
import { S, comment, on, select } from '../store.js';
import { askedAt, messages, num, patch, removeComments, where } from '../threads.js';
import { openCompare } from './compare.js';
import { stageEl } from './stage.js';
import { sendComments } from '../panels/handoff.js';
import { decideCurrent, reviewing, reviewStep, stopReview } from '../panels/review.js';

/**
 * The thread a comment pin opens on the canvas: the comment, the replies from
 * you and your agent, a reply box, and what the comment's status asks of you
 * (an addressed comment waits for you to accept the change or reopen it).
 * It follows its pin as the canvas moves.
 */

let card = null;
let shown = null; // {id, updated, reopen} on screen
let draft = '';
let reopen = false; // the reply box reopens the comment (R in a review)

/** Puts the cursor in the reply box; `reopening` makes Enter send the reply and reopen the comment. */
export function focusReply(reopening = false) {
  reopen = reopening;
  shown = null;
  sync();
  card?.querySelector('textarea')?.focus();
}

export function closeThread() {
  card?.remove();
  card = null;
  shown = null;
}

function more(e, c) {
  menu(e.currentTarget, [
    c.status === 'open' ? { label: 'Send to your agent', run: () => sendComments([c.id]) } : null,
    { label: 'Copy for your agent', run: () => copy(`${c.id} in taste/pages/${c.item}: ${c.body}`, 'Copied') },
    c.status !== 'open' ? { label: 'Reopen', run: () => patch([c.id], { status: 'open' }) } : null,
    c.status !== 'closed' ? { label: 'Close', run: () => patch([c.id], { status: 'closed' }) } : null,
    '-',
    { label: 'Delete comment', danger: true, run: () => removeComments([c.id]).then(() => select(S.sel)) },
  ]);
}

/** What the status asks of you, between the thread and the reply box. */
function verdict(c, send) {
  const r = reviewing(c.id);
  if (c.status === 'addressed')
    return h(
      'div.th-verdict',
      {},
      h('span.th-state', {}, 'Your agent changed this.'),
      h('button.btn.btn-line', { title: `The screen now and as it was when you asked  ${r ? 'B' : '⇧H'}`, onclick: () => openCompare(c.item, { since: askedAt(c) }) }, 'Before and after'),
      h('div.th-decide', {}, h('button.btn.btn-line', { title: `Reopen, with your reply if you wrote one  ${r ? 'R' : ''}`.trim(), onclick: () => send('open') }, 'Reopen'), h('button.btn.btn-solid', { title: `The change is right  ${r ? '↵' : '⌘↵'}`, onclick: () => send('closed') }, 'Close')),
    );
  if (c.status === 'closed') return h('div.th-verdict.is-row', {}, h('span.th-state', {}, 'Closed.'), h('button.btn.btn-line', { onclick: () => send('open') }, 'Reopen'));
  return null;
}

function build(c) {
  const placeholder = reopen ? 'What is still wrong? ↵ reopens it' : c.status === 'open' ? 'Reply' : 'Reply, or say what is still wrong';
  const text = h('textarea.textarea', { rows: 1, placeholder, 'aria-label': 'Reply', value: draft });
  const grow = () => {
    text.style.height = 'auto';
    text.style.height = `${Math.min(text.scrollHeight, 140)}px`;
  };
  const send = (status) => {
    const reply = text.value.trim();
    if (!reply && !status) return text.focus();
    draft = '';
    text.value = '';
    reopen = false;
    // In a review a decision moves on to the next comment.
    if (status && reviewing(c.id)) return decideCurrent(status, reply);
    return patch([c.id], { ...(reply ? { reply } : {}), ...(status ? { status } : {}) });
  };
  text.addEventListener('input', () => ((draft = text.value), grow()));
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.preventDefault(), send(c.status === 'open' ? 'closed' : c.status === 'addressed' ? 'closed' : undefined);
    else if (e.key === 'Enter' && !e.shiftKey) e.preventDefault(), send(reopen ? 'open' : undefined);
    else if (e.key === 'Escape') text.value || reopen ? ((text.value = draft = ''), (reopen = false), (text.placeholder = 'Reply'), grow(), text.blur()) : close();
  });
  // In a review the card steps through its queue; otherwise a pin or the inbox picks the next comment.
  const steps = reviewing(c.id) && S.review.queue.length > 1;
  const close = () => (reviewing(c.id) ? stopReview() : select(S.sel));
  const body = h('div.th-body', {}, messages(c));
  const el = h(
    'div.thread',
    { role: 'dialog', 'aria-label': `Comment ${c.n}`, onpointerdown: (e) => e.stopPropagation(), onwheel: (e) => e.stopPropagation() },
    h(
      'div.th-head',
      {},
      num(c),
      h('span.th-where', { title: `taste/pages/${c.item}` }, where(c)),
      steps ? h('button.icon-btn', { title: 'Previous  K', 'aria-label': 'Previous comment', onclick: () => reviewStep(-1) }, icon('prev')) : null,
      steps ? h('button.icon-btn', { title: 'Next  J', 'aria-label': 'Next comment', onclick: () => reviewStep(1) }, icon('next')) : null,
      c.status === 'open' ? h('button.icon-btn', { title: 'Resolve: close the comment  ⌘↵', 'aria-label': 'Resolve', onclick: () => send('closed') }, icon('check')) : null,
      h('button.icon-btn', { title: 'More', 'aria-label': 'More', onclick: (e) => more(e, c) }, icon('more')),
      h('button.icon-btn', { title: reviewing(c.id) ? 'Leave the review  Esc' : 'Close  Esc', 'aria-label': 'Close the thread', onclick: close }, icon('close')),
    ),
    body,
    verdict(c, send),
    h('div.th-reply', {}, text, h('button.icon-btn.th-send', { title: 'Reply  ↵', 'aria-label': 'Send reply', onclick: () => send() }, icon('send'))),
  );
  requestAnimationFrame(() => {
    body.scrollTop = body.scrollHeight;
    grow();
  });
  return el;
}

/**
 * Keeps the card beside its pin, out of sight while the pin is. It goes to the
 * right of the pin; with no room there, to the left of the element the comment
 * is about, so the card never covers it; then below it.
 */
export function placeThread() {
  if (!card) return;
  const pin = document.querySelector(`.pin[data-comment="${CSS.escape(shown.id)}"]`);
  const stage = stageEl().getBoundingClientRect();
  const r = pin?.getBoundingClientRect();
  if (!r || !r.width) return void (card.style.visibility = 'hidden');
  card.style.visibility = '';
  const about = pin.parentElement.querySelector('.outline.is-comment')?.getBoundingClientRect() || r;
  const w = card.offsetWidth;
  const hgt = card.offsetHeight;
  const room = (x) => x >= 12 && x + w <= stage.width - 12;
  let x = r.right - stage.left + 8;
  let y = r.top - stage.top - 2;
  if (!room(x)) {
    x = Math.min(about.left, r.left) - stage.left - w - 10;
    if (!room(x)) {
      x = Math.min(Math.max(12, r.left - stage.left - w + r.width), stage.width - w - 12);
      y = Math.max(about.bottom, r.bottom) - stage.top + 10;
    }
  }
  y = Math.max(12, Math.min(y, stage.height - hgt - 12));
  card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function sync() {
  const c = S.comment ? comment(S.comment) : null;
  if (!c) return closeThread();
  if (shown?.id === c.id && shown.updated === c.updated && shown.review === !!S.review && card) return;
  if (shown?.id && shown.id !== c.id) reopen = false;
  const typing = card?.contains(document.activeElement);
  if (shown?.id !== c.id) draft = '';
  const next = build(c);
  if (card) card.replaceWith(next);
  else stageEl().append(next);
  card = next;
  shown = { id: c.id, updated: c.updated, review: !!S.review };
  if (typing) card.querySelector('textarea')?.focus();
  placeThread();
  // The pin moves into place once the canvas has brought the comment into view.
  setTimeout(placeThread, 260);
}

export function initThread() {
  on('sel state review', sync);
  on('camera', placeThread);
  addEventListener('resize', placeThread);
}
