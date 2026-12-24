import { api } from '../api.js';
import { attempt, copy, h } from '../dom.js';
import { icon } from '../icons.js';
import { S } from '../store.js';
import { atWork } from '../agent/at-work.js';
import { openAgents } from '../agent/details.js';
import { MODES, chatName, modelName, sendComments, sendPrefs, setSendPrefs, target } from '../agent/send-to.js';
import { agentName } from '../agent/tasks.js';

/**
 * Handing comments to an agent, at the foot of the Comments tab: which way
 * they go (your chat, or agents in the background), who that is now, a note
 * and Send. What sending does is in agent/send-to.js; the prompt can also be
 * copied into any agent.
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

const comments = (n) => `${n} comment${n === 1 ? '' : 's'}`;

/** Chat or background: which way your comments go, always in view, and a click to change it. */
function modes() {
  const { mode } = sendPrefs();
  return h(
    'div.seg.ho-modes',
    { role: 'group', 'aria-label': 'Where comments go' },
    Object.entries(MODES).map(([id, m]) => h('button', { 'aria-pressed': String(mode === id), title: m.about, onclick: () => setSendPrefs({ mode: id }) }, m.label)),
  );
}

/** Who that is now: `{cls, icon, kind, text, tip}`. */
function current() {
  const waits = S.agent?.pending;
  const to = target();
  if (to.kind === 'background') {
    const p = sendPrefs();
    const busy = atWork().filter((a) => a.task);
    const who = `${agentName(p.agent)}${modelName(p) ? ` ${modelName(p)}` : ''}`;
    return {
      cls: busy.length ? 'is-working' : 'is-ready',
      icon: 'agent',
      kind: 'Background',
      text: busy.length > 1 ? `${busy.length} agents working` : busy.length ? busy[0].step : `starts ${who}`,
      tip: `Send starts ${who} on this computer, apart from your chats: ${p.each ? 'one agent for each screen' : 'one agent for everything'}, ${p.scope === 'code' ? 'designs and code' : 'designs only'}.`,
    };
  }
  const { chat } = to;
  if (!chat) return { cls: waits ? 'is-waiting' : '', icon: 'comment', kind: 'Chat', text: waits ? `${waits.count ? comments(waits.count) : 'a note'} waiting for one to listen` : 'none is listening', tip: 'What you send waits until an agent you talk to listens.' };
  return { cls: chat.waits ? 'is-live' : 'is-working', icon: 'comment', kind: 'Chat', text: chat.waits ? chatName(chat) : `${chatName(chat)}: ${chat.step}`, tip: `${chatName(chat)}, ${chat.name}${chat.app ? ` in ${chat.app}` : ''}. ${chat.waits ? 'It is listening.' : 'What you send now is next for it.'}` };
}

/** One line on who gets what you send, or has it. A click opens the details and the settings. */
function status() {
  const c = current();
  return h('button.ho-status', { class: c.cls, title: `${c.tip} Click for details and settings.`, 'data-agents': 'foot', 'aria-haspopup': 'dialog', onclick: (e) => openAgents(e.currentTarget) }, h('span.ho-dot'), icon(c.icon, 13), h('b', {}, c.kind), h('span.ho-text', {}, c.text), icon('down', 11));
}

/** An agent took another step: the line changes in place. */
export function stepStatus(root) {
  const el = root.querySelector('.ho-status .ho-text');
  const { text } = current();
  if (el && el.textContent !== text) el.textContent = text;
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
  const can = n || target().kind === 'background' || !!target().chat;
  return h(
    'div.panel-foot.ho',
    {},
    h('div.ho-head', {}, modes(), h('button.ho-link', { onclick: copyPrompt, title: 'Copy a prompt with the open comments, for any agent' }, 'Copy prompt')),
    status(),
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
