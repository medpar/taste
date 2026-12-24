import { api } from '../api.js';
import { attempt, toast } from '../dom.js';
import { S, comment, emit } from '../store.js';
import { chats } from './at-work.js';
import { agentName, ask, prefs } from './tasks.js';

/**
 * Where the comments you send go. There are two ways to work with an agent:
 * a chat, the one you talk to in some app and asked to listen, or agents that
 * Taste starts in the background, which know nothing of your chats. Which one
 * is yours to choose, and what the background ones may do, for each project.
 */

export const MODES = {
  auto: { label: 'Auto', about: 'To your chat while one listens or works on your comments; else to a new agent in the background' },
  chat: { label: 'Chat', about: 'Always to your chat. With none listening, comments wait until one does' },
  background: { label: 'Background', about: 'Always to new agents that Taste starts on this computer, apart from your chats' },
};

const key = () => `taste.send-to:${S.project?.root}`;
let kept = { key: null, value: {} };

function saved() {
  if (kept.key !== key()) {
    kept = { key: key(), value: {} };
    try {
      kept.value = JSON.parse(localStorage.getItem(key())) || {};
    } catch {}
  }
  return kept.value;
}

/** `{mode, chat, agent, model, scope, each}`; the agent is the one of your last request until you choose here. */
export function sendPrefs() {
  const v = saved();
  const last = prefs();
  const own = S.agents.some((a) => a.id === v.agent);
  return { mode: MODES[v.mode] ? v.mode : 'auto', chat: v.chat || null, agent: own ? v.agent : last.agent, model: own ? v.model || '' : last.model, scope: v.scope === 'code' ? 'code' : 'designs', each: v.each !== false };
}

export function setSendPrefs(patch) {
  kept = { key: key(), value: { ...saved(), ...patch } };
  try {
    localStorage.setItem(key(), JSON.stringify(kept.value));
  } catch {}
  emit('agent');
}

/** Who gets what you send now: `{kind: 'chat', chat}`, with no chat while none is there, or `{kind: 'background'}`. */
export function target() {
  const p = sendPrefs();
  if (p.mode === 'background' && S.agents.length) return { kind: 'background' };
  const list = chats();
  // The chat you chose, else one that listens, else the one busy with your last comments.
  const chat = list.find((c) => c.id === p.chat) || list.find((c) => c.waits) || list[0] || null;
  return !chat && p.mode === 'auto' && S.agents.length ? { kind: 'background' } : { kind: 'chat', chat };
}

export const modelName = (p) => S.agents.find((a) => a.id === p.agent)?.models.find((m) => m.id === p.model)?.name || '';

const count = (n) => (n ? `${n} comment${n > 1 ? 's' : ''}` : 'Your note');

/** Sends comments to the agent: the ones given, or every open one. */
export async function sendComments(ids, note = '') {
  const to = target();
  let list = ids ?? S.comments.filter((c) => c.status === 'open').map((c) => c.id);
  if (to.kind === 'background') {
    const { agent, model, scope, each } = sendPrefs();
    const tasks = await ask({ prompt: note, comments: list, agent, model, scope, each });
    if (!tasks) return null;
    toast(`${count(list.length)} went to ${tasks.length > 1 ? `${tasks.length} background agents, one per screen` : `${agentName(agent)}, in the background`}`);
    return { ids: list };
  }
  const { chat } = to;
  if (chat && !chat.waits) {
    // What it already has is not sent twice, unless you wrote in it or opened it again since.
    const has = (c) => c && chat.comments.includes(c.id) && !(Date.parse(c.updated) > Date.parse(chat.tookAt));
    list = list.filter((id) => !has(comment(id)));
    if (!list.length && !note.trim()) return void toast(`“${chatName(chat)}” has these already`);
  }
  const r = await attempt(() => api('POST', '/api/handoff', { ids: list, note, ...(chat?.chosen ? { to: chat.id } : {}) }));
  if (!r) return null;
  toast(`${count(r.ids.length)} ${!chat ? 'will go to your chat when it listens' : chat.waits ? `went to “${chatName(chat)}”` : `will go to “${chatName(chat)}” when it is done with the last ones`}`);
  return r;
}

/** A chat by its title; without one, by its agent. */
export const chatName = (c) => c.chat?.title || (c.chat ? `${c.name}, ${c.chat.id.slice(0, 8)}` : c.name);
