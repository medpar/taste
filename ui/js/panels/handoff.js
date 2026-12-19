import { api } from '../api.js';
import { attempt, copy, h, toast } from '../dom.js';
import { S } from '../store.js';
import { ago } from '../threads.js';

/**
 * Handing comments to an agent, at the foot of the Comments tab. An agent
 * that runs `taste wait` (or calls taste_wait) listens; Send gives it the open
 * comments, with a note. Without a listening agent, Send queues them for the
 * next wait, and the prompt can be copied into any agent instead.
 */

const key = () => `taste.autosend:${S.project?.root}`;
let draft = '';
export const autoSend = () => {
  try {
    return localStorage.getItem(key()) === '1';
  } catch {
    return false;
  }
};

/** Sends comments to the agent: the ones given, or every open one. */
export async function sendComments(ids, note = '') {
  const r = await attempt(() => api('POST', '/api/handoff', { ids, note }));
  if (!r) return null;
  const n = r.ids.length;
  const what = n ? `${n} comment${n > 1 ? 's' : ''}` : 'your note';
  toast(S.agent?.listening ? `Sent ${what} to your agent` : `${what[0].toUpperCase()}${what.slice(1)} will go to your agent when it runs taste wait`);
  return r;
}

const when = (iso) => (ago(iso) === 'now' ? 'just now' : `${ago(iso)} ago`);
const comments = (n) => `${n} comment${n === 1 ? '' : 's'}`;
const recent = (t) => t && Date.now() - Date.parse(t.at) < 3600e3;

/** One line on what the agent is doing with the comments. */
function status() {
  const a = S.agent || {};
  if (a.pending) return h('p.ho-status.is-waiting', {}, `Sent ${a.pending.count ? comments(a.pending.count) : 'a note'}. `, a.listening ? 'Your agent is picking it up.' : ['Waiting for your agent to run ', h('code', {}, 'taste wait'), '.']);
  if (a.listening) return h('p.ho-status.is-live', {}, recent(a.taken) ? `Your agent is listening. It took ${comments(a.taken.ids.length)} ${when(a.taken.at)}.` : 'Your agent is listening.');
  if (recent(a.taken)) return h('p.ho-status', {}, `Your agent took ${comments(a.taken.ids.length)} ${when(a.taken.at)} and is working on ${a.taken.ids.length === 1 ? 'it' : 'them'}.`);
  return h('p.ho-status', {}, 'No agent is listening. Ask yours to run ', h('code', {}, 'taste wait'), ', or copy a prompt.');
}

async function copyPrompt() {
  const r = await attempt(() => api('GET', '/api/prompt'));
  if (r) copy(r.text, 'Prompt copied. Paste it into your agent.');
}

/** The foot: status, an optional note, Send, and the prompt as a fallback. `ids` are the open comments in view. */
export function handoff(ids) {
  const note = h('input.input', { placeholder: 'Note for your agent (optional)', 'aria-label': 'Note for your agent', spellcheck: true, value: draft, oninput: (e) => (draft = e.target.value) });
  const n = ids.length;
  const send = async () => {
    if (!n && !note.value.trim()) return note.focus();
    const text = note.value;
    note.value = draft = '';
    // Safari keeps the focus in the field after a click on the button, and the panel waits for it to leave before it redraws.
    note.blur();
    if (!(await sendComments(ids, text))) {
      draft = text;
      if (note.isConnected) note.value = text;
    }
  };
  note.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') send();
    if (e.key === 'Escape') note.blur();
  });
  const auto = h('input', {
    type: 'checkbox',
    checked: autoSend(),
    onchange: (e) => {
      try {
        e.target.checked ? localStorage.setItem(key(), '1') : localStorage.removeItem(key());
      } catch {}
    },
  });
  return h(
    'div.panel-foot.ho',
    {},
    status(),
    note,
    h('button.btn.btn-solid', { onclick: send, disabled: !n && !S.agent?.listening, title: 'Send the open comments in this list' }, n ? `Send ${n} comment${n > 1 ? 's' : ''} to your agent` : 'Send a note to your agent'),
    h('div.ho-more', {}, h('label.ho-auto', { title: 'Each comment you add goes to your agent at once' }, auto, 'Send as I comment'), h('button.link', { onclick: copyPrompt }, 'Copy prompt')),
  );
}
