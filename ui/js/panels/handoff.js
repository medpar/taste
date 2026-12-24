import { api } from '../api.js';
import { attempt, copy, h, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S } from '../store.js';
import { ago } from '../threads.js';
import { connectHelp } from './connect.js';
import { atWork, busyChat, listening } from '../agent/at-work.js';
import { openAgents } from '../agent/details.js';
import { agentName, ask, prefs } from '../agent/tasks.js';

/**
 * Handing comments to an agent, at the foot of the Comments tab. An agent
 * that runs `taste wait` (or calls taste_wait) listens; Send gives it the open
 * comments, with a note. With none listening, Send starts one on this
 * computer, one per screen; but a chat still busy with the last comments gets
 * these next, rather than a second agent beside it. With neither, it queues them for the next wait,
 * and the prompt can be copied into any agent instead.
 */

const key = () => `taste.autosend:${S.project?.root}`;
let draft = '';
let autoCacheKey = null;
let autoCacheVal = false;
export const autoSend = () => {
  const k = key();
  if (autoCacheKey === k) return autoCacheVal;
  autoCacheKey = k;
  try {
    autoCacheVal = localStorage.getItem(k) === '1';
  } catch {
    autoCacheVal = false;
  }
  return autoCacheVal;
};

/** Sends comments to the agent: the ones given, or every open one. */
export async function sendComments(ids, note = '') {
  const chat = busyChat();
  if (!S.agent?.listening && !chat && S.agents.length) {
    const comments = ids ?? S.comments.filter((c) => c.status === 'open').map((c) => c.id);
    const tasks = await ask({ prompt: note, comments, each: true });
    if (!tasks) return null;
    const n = comments.length;
    toast(`${n ? `${n} comment${n > 1 ? 's' : ''}` : 'Your note'} went to ${tasks.length > 1 ? `${tasks.length} agents, one per screen` : agentName(prefs().agent)}`);
    return { ids: comments };
  }
  if (chat && !S.agent?.listening) {
    // What it already has is not sent twice, unless you wrote in it or opened it again since.
    const has = (c) => chat.comments.includes(c.id) && !(Date.parse(c.updated) > Date.parse(chat.tookAt));
    ids = S.comments.filter((c) => c.status === 'open' && (!ids || ids.includes(c.id)) && !has(c)).map((c) => c.id);
    if (!ids.length && !note.trim()) return void toast(`${chat.name} has these already`);
  }
  const r = await attempt(() => api('POST', '/api/handoff', { ids, note }));
  if (!r) return null;
  const n = r.ids.length;
  const what = n ? `${n} comment${n > 1 ? 's' : ''}` : 'your note';
  toast(S.agent?.listening ? `Sent ${what} to ${listening()[0].name}` : chat ? `${what[0].toUpperCase()}${what.slice(1)} will go to ${chat.name} when it is done with the last ones` : `${what[0].toUpperCase()}${what.slice(1)} will go to your agent when it runs taste wait`);
  return r;
}

const when = (iso) => (ago(iso) === 'now' ? 'just now' : `${ago(iso)} ago`);
const comments = (n) => `${n} comment${n === 1 ? '' : 's'}`;
const recent = (t) => t && Date.now() - Date.parse(t.at) < 3600e3;

/** One line on who has the comments or gets them next. A click opens the details, and a way to follow them. */
function status() {
  const a = S.agent || {};
  const line = (cls, text, tip) => h('button.ho-status', { class: cls, title: `${tip} Click for details.`, 'data-agents': 'foot', 'aria-haspopup': 'dialog', onclick: (e) => openAgents(e.currentTarget) }, h('span.ho-dot'), h('span.ho-text', {}, text), icon('down', 11));
  const busy = atWork();
  const [ear] = listening();
  if (a.pending && !busy.length) return line('is-waiting', `Sent ${a.pending.count ? comments(a.pending.count) : 'a note'}`, ear ? `${ear.name} is picking it up.` : 'It goes to your agent when it runs taste wait.');
  if (busy.length) return line('is-working', doing(busy), ear ? `${ear.name} listens too: Send hands it the open comments.` : busyChat() ? 'What you send now is next for it.' : S.agents.length ? `Send starts ${agentName(prefs().agent)} on the open comments.` : 'What you send now waits for it to listen again.');
  if (ear) return line('is-live', recent(a.taken) ? `${ear.name} listening · took ${comments(a.taken.ids.length)} ${when(a.taken.at)}` : `${ear.name} listening`, 'Send hands it the open comments at once.');
  if (S.agents.length) return line('is-ready', `Send starts ${agentName(prefs().agent)}`, 'It runs on this computer, one agent for each screen with comments.');
  if (recent(a.taken)) return line('is-working', `Agent working on ${comments(a.taken.ids.length)}`, `Taken ${when(a.taken.at)}.`);
  return h(
    'p.ho-status',
    { title: 'Ask your agent to run taste wait, then Send hands it the open comments. Or copy a prompt into any agent.' },
    h('span.ho-dot'),
    'No agent listening · ',
    h('button.ho-inline', { onclick: connectHelp, title: 'How to connect an agent' }, 'Connect…'),
  );
}

const doing = (busy) => (busy.length > 1 ? `${busy.length} agents working` : `${busy[0].name} · ${busy[0].step}`);

/** An agent took another step: the line changes in place. */
export function stepStatus(root) {
  const busy = atWork();
  const el = root.querySelector('.ho-status.is-working .ho-text');
  if (el && busy.length) el.textContent = doing(busy);
}

async function copyPrompt() {
  const r = await attempt(() => api('GET', '/api/prompt'));
  if (r) copy(r.text, 'Prompt copied. Paste it into your agent.');
}

/** The foot: status, a note, Send, and the prompt as a fallback. `ids` are the open comments in view. */
export function handoff(ids) {
  const note = h('textarea.ho-note', { rows: 1, placeholder: 'Add a note for your agent', 'aria-label': 'Note for your agent', spellcheck: true, value: draft });
  const grow = () => {
    note.style.height = 'auto';
    note.style.height = `${Math.min(note.scrollHeight, 96)}px`;
  };
  note.addEventListener('input', () => ((draft = note.value), grow()));
  if (draft) requestAnimationFrame(grow);
  const n = ids.length;
  const send = async () => {
    if (!n && !note.value.trim()) return note.focus();
    const text = note.value;
    note.value = draft = '';
    grow();
    // Safari keeps the focus in the field after a click on the button, and the panel waits for it to leave before it redraws.
    note.blur();
    if (!(await sendComments(ids, text))) {
      draft = text;
      if (note.isConnected) (note.value = text), grow();
    }
  };
  note.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), send());
    if (e.key === 'Escape') note.blur();
  });
  const auto = h('input', {
    type: 'checkbox',
    checked: autoSend(),
    onchange: (e) => {
      autoCacheKey = key();
      autoCacheVal = e.target.checked;
      try {
        e.target.checked ? localStorage.setItem(autoCacheKey, '1') : localStorage.removeItem(autoCacheKey);
      } catch {}
    },
  });
  const can = n || S.agent?.listening;
  return h(
    'div.panel-foot.ho',
    {},
    h('div.ho-head', {}, status(), h('button.ho-link', { onclick: copyPrompt, title: 'Copy a prompt with the open comments, for any agent' }, 'Copy prompt')),
    h(
      'div.ho-box',
      { onclick: (e) => e.target === e.currentTarget && note.focus() },
      note,
      h(
        'div.ho-row',
        {},
        h('label.ho-auto', { title: 'Each comment you add goes to your agent at once' }, auto, 'Send as I comment'),
        h('button.btn.btn-solid.ho-send', { onclick: send, disabled: !can, title: n ? 'Send the open comments in this list  ↵' : 'Send the note  ↵' }, n ? `Send ${n}` : 'Send', icon('send', 13)),
      ),
    ),
  );
}
