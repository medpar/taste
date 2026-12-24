import { api } from '../api.js';
import { CLOUD } from '../cloud.js';
import { P, follow } from '../collab/presence.js';
import { attempt, h, menu } from '../dom.js';
import { icon } from '../icons.js';
import { S, comment, item, select, setPage, setPanel } from '../store.js';
import { reveal } from '../canvas/view.js';
import { connectHelp } from '../panels/connect.js';
import { focusComment } from '../threads.js';
import { agentMenu } from './ask.js';
import { atWork, chats, listening } from './at-work.js';
import { closeAgents } from './details.js';
import { MODES, chatName, modelName, sendPrefs, setSendPrefs, target } from './send-to.js';
import { agentName, stopTask } from './tasks.js';

/**
 * What the agents' details show: where your comments go, then the two kinds
 * of agent apart. Your chats, with their name, folder and app; and the ones
 * Taste starts in the background, with how they are started.
 */

const SHOWN = 4;

export const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const spell = (since) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(since)) / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};

function show(id) {
  const it = item(id);
  if (!it) return;
  if (it.page !== S.page) setPage(it.page);
  requestAnimationFrame(() => (select([id]), reveal([id])));
}

const line = (label, ...kids) => h('div.ag-line', {}, h('span.ag-label', {}, label), h('div', {}, kids));
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, '~');

/** Where an agent is: a chat's folder and the app it is in, or the folder of one in the background and what it may change. */
function whereabouts(a) {
  if (a.task) return [line('Folder', tilde(S.project?.repo)), line('Changes', a.scope === 'code' ? 'Designs and code' : 'Designs only')];
  return [
    a.app || a.chat?.title ? line('Agent', h('div.ag-links', {}, h('span', {}, a.app ? `${a.name} in ${a.app}` : a.name), a.bundle ? h('button.link', { title: `Bring ${a.app} to the front`, onclick: () => attempt(() => api('POST', '/api/agents/open', { id: a.id })) }, 'Open') : null)) : null,
    a.cwd ? line('Folder', a.cwd) : null,
  ];
}

/** With several chats, the one that gets your comments: a click on another picks it. */
function picks(a) {
  if (CLOUD || a.task || chats().filter((c) => c.chosen).length < 2 || !chats().some((c) => c.id === a.id)) return null;
  const on = target().chat?.id === a.id;
  return line('Send', on ? 'Your comments go here' : h('button.link', { onclick: () => setSendPrefs({ chat: a.id, ...(sendPrefs().mode === 'background' ? { mode: 'auto' } : {}) }) }, 'Send comments here'));
}

/** A chat goes by its own name; one in the background by its agent and model. */
const title = (a) => (a.chat ? h('b', { title: `${chatName(a)}\n${a.chat.id}` }, a.chat.title || a.name, a.chat.title ? null : h('small', {}, ` ${a.chat.id.slice(0, 8)}`)) : h('b', {}, a.name, a.model ? h('small', {}, ` ${a.model}`) : null));

const rest = (list) => (list.length > SHOWN ? h('span.ag-more', {}, `and ${list.length - SHOWN} more`) : null);

function commentRows(a) {
  const list = a.comments.map(comment).filter(Boolean);
  if (!list.length) return a.comments.length ? plural(a.comments.length, 'comment') : null;
  const done = list.filter((c) => c.status !== 'open').length;
  // What is left comes first.
  const sorted = [...list].sort((x, y) => (x.status === 'open' ? 0 : 1) - (y.status === 'open' ? 0 : 1));
  return [
    h('span', {}, `${done} of ${list.length} done`),
    sorted.slice(0, SHOWN).map((c) => h('button.ag-comment', { class: `is-${c.status}`, title: c.body, onclick: () => focusComment(c) }, h('span.c-num', { class: `is-${c.status}` }, String(c.n)), h('span', {}, c.body || 'An image'))),
    rest(sorted),
  ];
}

function worker(a) {
  const following = P.following === a.id;
  const screens = a.screens.map((id) => h('button.link', { title: 'Show it on the canvas', onclick: () => show(id) }, item(id).title));
  return h(
    'section.ag',
    { 'data-agent': a.id },
    h(
      'div.ag-head',
      {},
      h('span.ag-dot'),
      title(a),
      a.since ? h('span.ag-time', { title: 'Working for' }, spell(a.since)) : null,
      a.screens.length ? h('button.btn', { class: following ? 'btn-line' : 'btn-solid', 'aria-pressed': String(following), title: following ? 'Stop following  Esc' : 'Your view goes to the screen it works on, until you move the canvas', onclick: () => (follow(following ? null : a.id), following || closeAgents()) }, following ? 'Following' : 'Follow') : null,
    ),
    h('p.ag-step', {}, a.step),
    screens.length ? line(a.screens[0] === a.screen ? 'On' : 'Screens', h('div.ag-links', {}, screens.slice(0, SHOWN), rest(screens))) : null,
    a.note ? line('Asked', h('span.ag-note', { title: a.note }, a.note)) : null,
    a.comments.length ? line('Comments', commentRows(a)) : null,
    picks(a),
    !CLOUD && !a.task && target().chat?.id === a.id && S.agent?.pending?.count ? line('Next', `${plural(S.agent.pending.count, 'comment')} you sent since`) : null,
    whereabouts(a),
    a.task ? h('div.ag-foot', {}, h('button.link', { onclick: () => (setPanel('tasks'), closeAgents()) }, 'Show in Tasks'), h('button.link', { onclick: () => stopTask(a.task) }, 'Stop')) : null,
  );
}

const waits = (a) => h('section.ag.is-waiting', {}, h('div.ag-head', {}, h('span.ag-dot'), title(a)), h('p.ag-step', {}, 'Listening for your comments'), picks(a), whereabouts(a));

const heading = (name, glyph, about) => h('div.ag-group', {}, icon(glyph, 14), h('b', {}, name), h('p', {}, about));

/** Where your comments go, and what that means. */
function goes() {
  const { mode } = sendPrefs();
  return h(
    'section.ag-goes',
    {},
    h('div.ag-row', {}, h('b', {}, 'Send comments to'), h('div.seg', { role: 'group', 'aria-label': 'Send comments to' }, Object.entries(MODES).map(([id, m]) => h('button', { 'aria-pressed': String(mode === id), onclick: () => setSendPrefs({ mode: id }) }, m.label)))),
    h('p', {}, `${MODES[mode].about}.`),
  );
}

/** How the background agents that get your comments are started. */
function settings() {
  if (!S.agents.length) return h('p.ag-none', {}, 'Install Claude Code or Codex on this computer to use them.');
  const p = sendPrefs();
  const drop = (label, text, open) => h('div.ag-row', {}, h('span', {}, label), h('button.btn.ask-drop', { 'aria-haspopup': 'menu', onclick: open }, text, icon('down', 11)));
  const pick = (name, now, list) => (e) => menu(e.currentTarget, list.map(([v, label]) => ({ label, checked: v === now, run: () => setSendPrefs({ [name]: v }) })));
  return h(
    'div.ag-settings',
    {},
    drop('Agent', `${agentName(p.agent)}${modelName(p) ? `, ${modelName(p)}` : ''}`, (e) => agentMenu(e, () => {}, { get: sendPrefs, set: setSendPrefs })),
    drop('May change', p.scope === 'code' ? 'Designs and code' : 'Designs only', pick('scope', p.scope, [['designs', 'Designs only'], ['code', 'Designs and code']])),
    drop('For comments, start', p.each ? 'One for each screen' : 'One for all of them', pick('each', p.each, [[true, 'One for each screen, up to three at a time'], [false, 'One for all of them']])),
  );
}

export function sections() {
  const busy = atWork();
  if (CLOUD) return busy.map(worker);
  const inChats = [...busy.filter((a) => !a.task).map(worker), ...listening().map(waits)];
  const queued = S.tasks.filter((t) => t.status === 'queued').length;
  return [
    goes(),
    heading('Your chats', 'comment', 'The agent you talk to, in its own app. It knows what you talked about.'),
    inChats.length ? inChats : h('p.ag-none', {}, 'None is listening. ', h('button.link', { onclick: () => (closeAgents(), connectHelp()) }, 'Ask one to listen…')),
    heading('In the background', 'agent', 'New agents Taste starts for each request. They do not know your chats.'),
    busy.filter((a) => a.task).map(worker),
    queued ? h('p.ag-none', {}, `${plural(queued, 'task')} waiting for a turn`) : null,
    settings(),
  ];
}
