import { copy, h, menu } from '../dom.js';
import { icon } from '../icons.js';
import { S, comment, on, select } from '../store.js';
import { STATUS, askedAt, focusComment, messages, ordered, patch, removeComments, where } from '../threads.js';
import { openCompare } from './compare.js';
import { stageEl } from './stage.js';
import { sendComments } from '../panels/handoff.js';

/**
 * The thread a comment pin opens on the canvas: the comment, the replies from
 * you and your agent, a reply box, and what the comment's status asks of you
 * (an addressed comment waits for you to accept the change or reopen it).
 * It follows its pin as the canvas moves.
 */

let card = null;
let shown = null; // {id, updated} on screen
let draft = '';

export function closeThread() {
  card?.remove();
  card = null;
  shown = null;
}

/** Steps to the next or previous comment with the same status, across pages. */
function step(c, dir) {
  const list = ordered(S.comments.filter((x) => x.status === c.status));
  const i = list.findIndex((x) => x.id === c.id);
  const next = list[(i + dir + list.length) % list.length];
  if (next && next.id !== c.id) focusComment(next);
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

/** What the status asks for, above the reply box. */
function verdict(c, send) {
  if (c.status === 'addressed')
    return h(
      'div.th-verdict',
      {},
      h('button.btn.btn-line', { title: 'The screen now and as it was when you asked  ⇧H', onclick: () => openCompare(c.item, { since: askedAt(c) }) }, 'Before and after'),
      h('span.th-gap'),
      h('button.btn.btn-line', { title: 'Reopen, with your reply if you wrote one', onclick: () => send('open') }, 'Reopen'),
      h('button.btn.btn-solid', { title: 'The change is right  ⌘↵', onclick: () => send('closed') }, 'Close'),
    );
  if (c.status === 'closed') return h('div.th-verdict', {}, h('span', {}, 'Closed.'), h('button.btn.btn-line', { onclick: () => send('open') }, 'Reopen'));
  return null;
}

function build(c) {
  const text = h('textarea.textarea', { rows: 1, placeholder: c.status === 'open' ? 'Reply' : 'Reply, or say what is still wrong', 'aria-label': 'Reply', value: draft });
  const grow = () => {
    text.style.height = 'auto';
    text.style.height = `${Math.min(text.scrollHeight, 140)}px`;
  };
  const send = (status) => {
    const reply = text.value.trim();
    if (!reply && !status) return text.focus();
    draft = '';
    text.value = '';
    return patch([c.id], { ...(reply ? { reply } : {}), ...(status ? { status } : {}) });
  };
  text.addEventListener('input', () => ((draft = text.value), grow()));
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.preventDefault(), send(c.status === 'open' ? 'closed' : c.status === 'addressed' ? 'closed' : undefined);
    else if (e.key === 'Enter' && !e.shiftKey) e.preventDefault(), send();
    else if (e.key === 'Escape') text.value ? ((text.value = draft = ''), grow()) : select(S.sel);
  });
  const same = S.comments.filter((x) => x.status === c.status).length;
  const body = h('div.th-body', {}, messages(c));
  const el = h(
    'div.thread',
    { role: 'dialog', 'aria-label': `Comment ${c.n}`, onpointerdown: (e) => e.stopPropagation(), onwheel: (e) => e.stopPropagation() },
    h(
      'div.th-head',
      {},
      h('span.c-num', { class: `is-${c.status}`, title: STATUS[c.status] }, String(c.n)),
      h('span.th-where', { title: `taste/pages/${c.item}` }, where(c)),
      same > 1 ? h('button.icon-btn', { title: 'Previous comment', 'aria-label': 'Previous comment', onclick: () => step(c, -1) }, icon('prev')) : null,
      same > 1 ? h('button.icon-btn', { title: 'Next comment', 'aria-label': 'Next comment', onclick: () => step(c, 1) }, icon('next')) : null,
      c.status === 'open' ? h('button.icon-btn', { title: 'Close comment  ⌘↵', 'aria-label': 'Close comment', onclick: () => send('closed') }, icon('check')) : null,
      h('button.icon-btn', { title: 'More', 'aria-label': 'More', onclick: (e) => more(e, c) }, icon('more')),
      h('button.icon-btn', { title: 'Close  Esc', 'aria-label': 'Close the thread', onclick: () => select(S.sel) }, icon('close')),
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

/** Keeps the card beside its pin, on the side with room, and out of sight while the pin is. */
export function placeThread() {
  if (!card) return;
  const pin = document.querySelector(`.pin[data-comment="${CSS.escape(shown.id)}"]`);
  const stage = stageEl().getBoundingClientRect();
  const r = pin?.getBoundingClientRect();
  if (!r || !r.width) card.style.visibility = 'hidden';
  else {
    card.style.visibility = '';
    const w = card.offsetWidth;
    const hgt = card.offsetHeight;
    let x = r.right - stage.left + 10;
    if (x + w > stage.width - 12) x = r.left - stage.left - w - 10;
    const y = Math.max(12, Math.min(r.top - stage.top - 4, stage.height - hgt - 12));
    card.style.transform = `translate(${Math.round(Math.max(12, x))}px, ${Math.round(y)}px)`;
  }
}

function sync() {
  const c = S.comment && !S.review ? comment(S.comment) : null;
  if (!c) return closeThread();
  if (shown?.id === c.id && shown.updated === c.updated && card) return;
  const typing = card?.contains(document.activeElement);
  if (shown?.id !== c.id) draft = '';
  const next = build(c);
  if (card) card.replaceWith(next);
  else stageEl().append(next);
  card = next;
  shown = { id: c.id, updated: c.updated };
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
