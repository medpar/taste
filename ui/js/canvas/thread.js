import { copy, h, menu } from '../dom.js';
import { icon } from '../icons.js';
import { S, comment, item, on, select } from '../store.js';
import { askedAt, messages, num, patch, removeComments, where } from '../threads.js';
import { cam, stageBox } from './camera.js';
import { openCompare } from './compare.js';
import { pinPoint } from './items.js';
import { rectsOf, stageEl } from './stage.js';
import { sendComments } from '../panels/handoff.js';
import { decideCurrent, reviewing, reviewStep, stopReview } from '../panels/review.js';
import { composer, keep } from '../compose/index.js';
import { mentions } from '../compose/mention.js';
import { CLOUD, me } from '../cloud.js';

/**
 * The thread a comment pin opens on the canvas: the comment, the replies from
 * you and your agent, a reply box, and what the comment's status asks of you
 * (an addressed comment waits for you to accept the change or reopen it).
 * It follows its pin as the canvas moves.
 */

let card = null;
let shown = null; // {id, updated, reopen} on screen
let draft = '';
let kept = keep(); // the reply's files and mentions, kept while the card redraws
let editing = null; // {id, key}: the message being rewritten, 'body' or a reply's time

/** Whether a comment or reply was written here: by you on this computer, by your name in a shared copy. */
const mine = (who) => (CLOUD ? !!who && who === me().name : who === 'you');

/** Draws the card again, on the same comment. */
const redraw = () => {
  if (shown) shown = { ...shown, updated: null };
  sync();
};

/** Opens the editor on one of your messages. */
export function editMessage(id, key = 'body') {
  editing = { id, key };
  redraw();
  const box = card?.querySelector('.th-editing textarea');
  box?.focus();
  box?.setSelectionRange(box.value.length, box.value.length);
  box?.scrollIntoView({ block: 'nearest' });
}

/** The editor that takes a message's place while you rewrite it. */
function editor(c, key) {
  if (editing?.id !== c.id || editing.key !== key) return null;
  const m = key === 'body' ? c : c.thread.find((r) => r.at === key);
  if (!m) return null;
  const text = h('textarea.textarea', { rows: 2, value: key === 'body' ? c.body : m.text, 'aria-label': 'Edit your message' });
  const refs = mentions(text, { screen: () => c.item, kept: { refs: [...(m.refs || [])], pending: [] } });
  const grow = () => {
    text.style.height = 'auto';
    text.style.height = `${Math.min(text.scrollHeight, 160)}px`;
  };
  const stop = () => {
    refs.close();
    editing = null;
    redraw();
  };
  const save = async () => {
    const value = text.value.trim();
    if (!value && !m.files?.length) return text.focus();
    const r = await refs.refs(value);
    refs.close();
    editing = null;
    await patch([c.id], key === 'body' ? { body: value, refs: r } : { edit: { at: key, text: value, refs: r } });
    redraw();
  };
  text.addEventListener('input', grow);
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) e.preventDefault(), save();
    else if (e.key === 'Escape') e.preventDefault(), stop();
  });
  requestAnimationFrame(grow);
  return h('div.th-editing', {}, text, h('div.th-edit-foot', {}, h('span', {}, '↵ saves, Esc cancels'), h('button.btn.btn-line', { onclick: stop }, 'Cancel'), h('button.btn.btn-solid', { onclick: save }, 'Save')));
}
let reopen = false; // the reply box reopens the comment (R in a review)
let cardSize = { w: 300, h: 160 };
let pinWidth = 22;

/** Puts the cursor in the reply box; `reopening` makes Enter send the reply and reopen the comment. */
export function focusReply(reopening = false) {
  reopen = reopening;
  shown = null;
  sync();
  card?.querySelector('textarea')?.focus();
}

export function closeThread() {
  card?._close?.();
  card?.remove();
  card = null;
  shown = null;
}

function more(e, c) {
  menu(e.currentTarget, [
    c.status === 'open' ? { label: 'Send to your agent', run: () => sendComments([c.id]) } : null,
    mine(c.author) ? { label: 'Edit comment', run: () => editMessage(c.id) } : null,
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
  const placeholder = reopen ? 'What is still wrong? ↵ reopens it' : c.status === 'open' ? 'Reply' : c.status === 'closed' ? 'Reply to reopen it' : 'Reply, or say what is still wrong';
  const text = h('textarea.textarea', { rows: 1, placeholder, 'aria-label': 'Reply', value: draft });
  const cx = composer(text, { screen: () => c.item, kept });
  const grow = () => {
    text.style.height = 'auto';
    text.style.height = `${Math.min(text.scrollHeight, 140)}px`;
  };
  const send = async (status) => {
    if (!text.value.trim() && !cx.hasFiles && !status) return text.focus();
    const { body: reply, files, refs } = await cx.value();
    draft = '';
    text.value = '';
    cx.reset();
    reopen = false;
    // A reply to a closed comment means it is not done: it opens again.
    if (!status && c.status === 'closed') status = 'open';
    // A follow-up on one waiting for review is the same: still wrong, so open (a review's Enter keeps the card).
    if (!status && c.status === 'addressed' && !reviewing(c.id)) status = 'open';
    // In a review a decision moves on to the next comment.
    if (status && reviewing(c.id)) return decideCurrent(status, reply, { files, refs });
    if (!reply && !files && !status) return;
    return patch([c.id], { ...(reply ? { reply } : {}), ...(files ? { files } : {}), ...(refs ? { refs } : {}), ...(status ? { status } : {}) });
  };
  text.addEventListener('input', () => ((draft = text.value), grow()));
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.preventDefault(), send(c.status === 'open' ? 'closed' : c.status === 'addressed' ? 'closed' : undefined);
    else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // In a review a reply stays on the card; elsewhere Enter sends what you wrote and closes the card.
      if (reviewing(c.id)) return send(reopen ? 'open' : undefined);
      if (text.value.trim() || cx.hasFiles) send(reopen ? 'open' : undefined);
      close();
    }
    else if (e.key === 'Escape') text.value || reopen ? ((text.value = draft = ''), (reopen = false), (text.placeholder = 'Reply'), grow(), text.blur()) : close();
  });
  // In a review the card steps through its queue; otherwise a pin or the inbox picks the next comment.
  const steps = reviewing(c.id) && S.review.queue.length > 1;
  const close = () => (reviewing(c.id) ? stopReview() : select(S.sel));
  const body = h('div.th-body', {}, messages(c, { mine, start: (key) => editMessage(c.id, key), box: (key) => editor(c, key) }));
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
    h('div.th-reply', {}, h('div.th-box', {}, text, cx.tray), cx.button(), h('button.icon-btn.th-send', { title: 'Reply  ↵', 'aria-label': 'Send reply', onclick: () => send() }, icon('send'))),
  );
  cx.listen(el);
  el._close = cx.close;
  requestAnimationFrame(() => {
    body.scrollTop = body.scrollHeight;
    grow();
  });
  return el;
}

function measureCard() {
  if (!card || !shown) return;
  cardSize = { w: card.offsetWidth || 300, h: card.offsetHeight || 160 };
  const pin = document.querySelector(`.pin[data-comment="${CSS.escape(shown.id)}"]`);
  if (pin?.offsetWidth) pinWidth = pin.offsetWidth;
}

/**
 * Keeps the card beside its pin, out of sight while the pin is. It goes to the
 * right of the pin; with no room there, to the left of the element the comment
 * is about, so the card never covers it; then below it.
 * Computed directly from camera and item coordinates so panning never forces layout.
 */
export function placeThread() {
  if (!card || !shown) return;
  const c = comment(shown.id);
  const it = c && item(c.item);
  if (!c || !it || cam.z < 0.07) return void (card.style.visibility = 'hidden');
  card.style.visibility = '';
  const stage = stageBox();
  const rect = rectsOf(it.id)?.[c.id] || c.anchor?.rect;
  const [px, py] = pinPoint(c, it, rectsOf(it.id)?.[c.id]);
  const pr = S.element?.item === it.id ? S.element.rect : null;
  const clear = pr && Math.abs(pr[0] + pr[2] - px) < 2 && Math.abs(pr[1] - py) < 2;
  const pinLeft = (it.x + px) * cam.z + cam.x + (clear ? 5 : 0);
  const pinBottom = (it.y + py) * cam.z + cam.y - (clear ? 5 : 0);
  const pinTop = pinBottom - 20;
  const pinRight = pinLeft + pinWidth;
  const aboutLeft = rect ? (it.x + rect[0]) * cam.z + cam.x : pinLeft;
  const aboutBottom = rect ? (it.y + rect[1] + rect[3]) * cam.z + cam.y : pinBottom;
  const w = cardSize.w;
  const hgt = cardSize.h;
  const room = (x) => x >= 12 && x + w <= stage.width - 12;
  let x = pinRight + 8;
  let y = pinTop - 2;
  if (!room(x)) {
    x = Math.min(aboutLeft, pinLeft) - w - 10;
    if (!room(x)) {
      x = Math.min(Math.max(12, pinLeft - w + pinWidth), stage.width - w - 12);
      y = Math.max(aboutBottom, pinBottom) + 10;
    }
  }
  y = Math.max(12, Math.min(y, stage.height - hgt - 12));
  card.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

function sync() {
  const c = S.comment ? comment(S.comment) : null;
  if (!c) return closeThread();
  if (shown?.id === c.id && shown.updated === c.updated && shown.review === !!S.review && card) return;
  if (shown?.id && shown.id !== c.id) reopen = false;
  const typing = card?.contains(document.activeElement);
  if (shown?.id !== c.id) {
    draft = '';
    editing = null;
    kept.files.reset();
    kept = keep();
  }
  const next = build(c);
  card?._close?.();
  if (card) card.replaceWith(next);
  else stageEl().append(next);
  card = next;
  shown = { id: c.id, updated: c.updated, review: !!S.review };
  if (typing) card.querySelector('textarea')?.focus();
  measureCard();
  placeThread();
  // Re-measure once the reply textarea auto-grows and frame rects settle.
  requestAnimationFrame(() => {
    measureCard();
    placeThread();
  });
  setTimeout(() => {
    measureCard();
    placeThread();
  }, 260);
  // Attached images grow the card as they load.
  for (const img of card.querySelectorAll('.th-files img')) if (!img.complete) img.addEventListener('load', () => (measureCard(), placeThread()), { once: true });
}

export function initThread() {
  on('sel state review', sync);
  on('camera', placeThread);
  addEventListener('resize', placeThread);
}
