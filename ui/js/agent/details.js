import { CLOUD } from '../cloud.js';
import { P, follow } from '../collab/presence.js';
import { api } from '../api.js';
import { attempt, h } from '../dom.js';
import { closeMenu } from '../menu.js';
import { S, comment, item, on, select, setPage, setPanel } from '../store.js';
import { reveal } from '../canvas/view.js';
import { connectHelp } from '../panels/connect.js';
import { focusComment } from '../threads.js';
import { agentMenu } from './ask.js';
import { atWork, busyChat, listening } from './at-work.js';
import { agentName, prefs, stopTask } from './tasks.js';

/**
 * The agents, in detail: who works, on what, on which screen and from where,
 * with a way to follow each. The AI circle in the toolbar and the foot of the
 * Comments tab open it; it stays right as they work.
 */

const SHOWN = 4;
let pop = null; // {el, anchor, sig, close}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const spell = (since) => {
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

/** Where an agent is: the chat you talk to it in, with its folder and app, or nowhere you can talk to it. */
function whereabouts(a) {
  if (a.task) return [line('Chat', 'None: it runs in the background, started from this canvas'), line('Folder', tilde(S.project?.repo)), line('Changes', a.scope === 'code' ? 'The designs and the code' : 'The designs only')];
  return [
    a.chat ? line('Chat', h('span.ag-chat', { title: `${a.chat.title || 'This chat has no name yet'}\n${a.chat.id}` }, a.chat.title || `Session ${a.chat.id.slice(0, 8)}`)) : null,
    a.cwd ? line('Folder', a.cwd) : null,
    a.app ? line('App', h('div.ag-links', {}, h('span', {}, a.app), a.bundle ? h('button.link', { title: `Bring ${a.app} to the front`, onclick: () => attempt(() => api('POST', '/api/agents/open', { id: a.id })) }, 'Open') : null)) : null,
  ];
}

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
      h('b', {}, a.name, a.model ? h('small', {}, ` ${a.model}`) : null),
      a.since ? h('span.ag-time', { title: 'Working for' }, spell(a.since)) : null,
      a.screens.length ? h('button.btn', { class: following ? 'btn-line' : 'btn-solid', 'aria-pressed': String(following), title: following ? 'Stop following  Esc' : 'Your view goes to the screen it works on, until you move the canvas', onclick: () => (follow(following ? null : a.id), following || closeAgents()) }, following ? 'Following' : 'Follow') : null,
    ),
    h('p.ag-step', {}, a.step),
    screens.length ? line(a.screens[0] === a.screen ? 'On' : 'Screens', h('div.ag-links', {}, screens.slice(0, SHOWN), rest(screens))) : null,
    a.note ? line('Asked', h('span.ag-note', { title: a.note }, a.note)) : null,
    a.comments.length ? line('Comments', commentRows(a)) : null,
    !a.task && S.agent?.pending?.count ? line('Next', `${plural(S.agent.pending.count, 'comment')} you sent since`) : null,
    whereabouts(a),
    a.task ? h('div.ag-foot', {}, h('button.link', { onclick: () => (setPanel('tasks'), closeAgents()) }, 'Show in Tasks'), h('button.link', { onclick: () => stopTask(a.task) }, 'Stop')) : null,
  );
}

const waits = (a) => h('section.ag.is-waiting', {}, h('div.ag-head', {}, h('span.ag-dot'), h('b', {}, a.name)), h('p.ag-step', {}, 'Listening: Send hands it the open comments at once.'), whereabouts(a));

/** With nobody listening, who gets the comments when you press Send. */
function starts() {
  if (!S.agents.length) return h('section.ag.is-idle', {}, h('div.ag-head', {}, h('span.ag-dot'), h('b', {}, 'No agent listening')), h('p.ag-step', {}, 'What you send waits for the next one that does. ', h('button.link', { onclick: () => (closeAgents(), connectHelp()) }, 'Connect…')));
  const p = prefs();
  const model = S.agents.find((a) => a.id === p.agent)?.models.find((m) => m.id === p.model)?.name;
  return h(
    'section.ag.is-idle',
    {},
    h('div.ag-head', {}, h('span.ag-dot'), h('b', {}, `Send starts ${agentName(p.agent)}`, model ? h('small', {}, ` ${model}`) : null), h('button.btn.btn-line', { 'aria-haspopup': 'menu', title: 'Which agent and model', onclick: (e) => agentMenu(e, draw) }, 'Change')),
    h('p.ag-step', {}, `No chat is listening, so Send starts new agents in the background, one for each screen with comments, in ${tilde(S.project?.repo)}. They may change ${p.scope === 'code' ? 'the designs and the code' : 'the designs only'}. `, h('button.link', { onclick: () => (closeAgents(), connectHelp()) }, 'Use a chat instead…')),
  );
}

function sections() {
  const busy = atWork();
  const idle = listening();
  const queued = S.tasks.filter((t) => t.status === 'queued').length;
  return [busy.map(worker), queued ? h('p.ag-queued', {}, `${plural(queued, 'task')} waiting for a turn`) : null, idle.map(waits), CLOUD || idle.length || busyChat() ? null : starts()];
}

/** What the list is made of, without what changes at every step: that is put in place, so a click is never lost to a redraw. */
const signature = () => JSON.stringify([atWork().map(({ step, task, ...a }) => [a, a.comments.map((id) => comment(id)?.status)]), listening(), P.following, S.tasks.filter((t) => t.status === 'queued').length, prefs(), S.agents.length, S.agent?.pending?.count]);

function draw() {
  if (!pop) return;
  if (CLOUD && !atWork().length) return closeAgents();
  const sig = signature();
  if (sig !== pop.sig) {
    const had = pop.el.contains(document.activeElement);
    pop.sig = sig;
    pop.el.replaceChildren(...sections().flat().filter(Boolean));
    if (had) pop.el.focus({ preventScroll: true });
    place();
  }
  for (const a of atWork()) {
    const el = pop.el.querySelector(`[data-agent="${a.id}"]`);
    const step = el?.querySelector('.ag-step');
    if (step && step.textContent !== a.step) step.textContent = a.step;
    const time = el?.querySelector('.ag-time');
    if (time) time.textContent = spell(a.since);
  }
}

function place() {
  const { el, box } = pop;
  const up = box.top > innerHeight / 2;
  el.style.left = `${Math.round(Math.max(8, Math.min(up ? box.left : box.right - el.offsetWidth, innerWidth - el.offsetWidth - 8)))}px`;
  if (up) el.style.bottom = `${Math.round(innerHeight - box.top + 6)}px`;
  else el.style.top = `${Math.round(box.bottom + 6)}px`;
  el.style.maxHeight = `${Math.round(up ? box.top - 14 : innerHeight - box.bottom - 14)}px`;
  el.style.setProperty('--origin', `${up ? 'left bottom' : 'right top'}`);
}

export function closeAgents() {
  if (!pop) return;
  const { el, off, from } = pop;
  const had = el.contains(document.activeElement);
  pop = null;
  off();
  el.remove();
  for (const b of document.querySelectorAll('[data-agents]')) b.setAttribute('aria-expanded', 'false');
  if (had) document.querySelector(`[data-agents="${from}"]`)?.focus();
}

/** Opens it at a button with `data-agents`, or closes it when that button opened it. */
export function openAgents(button) {
  const from = button?.dataset.agents;
  const was = pop?.from;
  closeAgents();
  if (was && was === from) return;
  closeMenu();
  const el = h('div.ag-pop', { role: 'dialog', 'aria-label': 'Agents', tabIndex: -1 });
  const outside = (e) => !el.contains(e.target) && !e.target.closest('.menu, [data-agents]') && closeAgents();
  const key = (e) => e.key === 'Escape' && !document.querySelector('.menu') && (e.stopPropagation(), closeAgents());
  const timer = setInterval(draw, 1000);
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', key, true);
  pop = { el, from, box: button.getBoundingClientRect(), sig: '', off: () => (clearInterval(timer), removeEventListener('pointerdown', outside, true), removeEventListener('keydown', key, true)) };
  button.setAttribute('aria-expanded', 'true');
  document.body.append(el);
  draw();
  el.focus({ preventScroll: true });
}

/** The AI circle in the toolbar: it breathes while an agent works, and is still while one only listens. */
export function agentAvatar() {
  const busy = atWork();
  const idle = listening();
  if (!busy.length && !idle.length) return null;
  const say = busy.length ? busy.map((a) => `${a.name}: ${a.step}`).join('\n') : `${idle[0].name} is listening`;
  return h(
    'button.avatar.is-agent',
    { class: [busy.length ? 'is-busy-agent' : '', busy.some((a) => a.id === P.following) ? 'is-following' : ''].filter(Boolean).join(' '), title: say, 'aria-label': busy.length ? `${plural(busy.length, 'agent')} working` : 'An agent is listening', 'aria-haspopup': 'dialog', 'aria-expanded': String(pop?.from === 'bar'), 'data-agents': 'bar', onclick: (e) => openAgents(e.currentTarget) },
    h('span', {}, 'AI'),
    busy.length > 1 ? h('span.avatar-count', {}, String(busy.length)) : null,
  );
}

/** Follows the agent at work, the next one if you follow one already. */
export function followAgent() {
  const list = atWork().filter((a) => a.screens.length);
  const next = list[(list.findIndex((a) => a.id === P.following) + 1) % list.length];
  if (next) follow(next.id);
}

export function initAgents() {
  on('state agent agent-step tasks task-step working peers', draw);
  // The circle's tooltip says what they do now, without drawing the toolbar again.
  on('agent-step task-step', () => {
    const el = document.querySelector('.avatar.is-agent');
    if (el) el.title = atWork().map((a) => `${a.name}: ${a.step}`).join('\n');
  });
}
