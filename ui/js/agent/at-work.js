import { bounds } from '../canvas/camera.js';
import { S, item } from '../store.js';
import { agentName, stepOn } from './tasks.js';

/**
 * The agents at work, whoever started them: tasks the canvas runs, and agents
 * in a terminal or an editor that took comments or change screens. One shape
 * for all, for the toolbar, the Comments tab, the canvas and following them:
 * {id, name, model, task, step, screen, screens, since, comments, note, chat, app, bundle, cwd, scope}.
 */

const fromTask = (t) => ({
  id: t.id,
  name: agentName(t.agent),
  model: S.agents.find((a) => a.id === t.agent)?.models.find((m) => m.id === t.model)?.name || t.model || null,
  task: t,
  step: t.last ? (t.last.say ? 'Thinking' : t.last.text) : 'Starting',
  screen: t.screen,
  screens: t.targets.map((x) => x.id),
  since: t.started,
  comments: t.comments || [],
  note: t.prompt,
  scope: t.scope,
});

const fromSession = (s) => ({
  id: s.id,
  name: s.agent,
  step: s.step || (s.took?.ids.length && !s.screen ? 'Reading the comments' : item(s.screen) ? `Working on ${item(s.screen).title}` : 'Working'),
  screen: s.screen,
  screens: s.screens || [],
  since: s.since,
  comments: s.took?.ids || [],
  tookAt: s.took?.at || null,
  note: s.took?.notes?.join('\n') || '',
  chat: s.thread,
  app: s.app,
  bundle: s.bundle,
  cwd: s.cwd,
});

const sessions = (state) => (S.agent?.sessions || []).filter((s) => s.state === state);

export function atWork() {
  const list = [...S.tasks.filter((t) => t.status === 'running').map(fromTask), ...sessions('working').map(fromSession)];
  // An agent on an older Taste only marks its screens.
  if (!list.length && S.working.length) list.push({ id: 'agent', name: 'Your agent', step: 'Working', screen: null, screens: S.working, since: null, comments: [], note: '' });
  return list.map((a) => ({ ...a, screens: [...new Set([a.screen, ...a.screens])].filter(item) }));
}

/** The agents that wait for the comments you send. */
export function listening() {
  const list = sessions('listening').map(fromSession);
  return list.length || !S.agent?.listening ? list : [{ id: 'listener', name: 'Your agent', comments: [], screens: [] }];
}

/**
 * The chats your comments can go to: the ones that listen (`waits`), then the
 * ones busy with what you sent before, which listen again when they are done.
 * `chosen` ones can be named as the only one to get something.
 */
export const chats = () => [...listening().map((c) => ({ ...c, waits: true, chosen: c.id !== 'listener' })), ...sessions('working').filter((s) => s.took).map((s) => ({ ...fromSession(s), waits: false, chosen: true }))];

/** Who has this comment now, or null. */
export const holderOf = (id) => atWork().find((a) => a.comments.includes(id))?.name || null;

/** What the label of a screen says while an agent works on it. */
export function workOn(id) {
  const step = stepOn(id);
  if (step) return step;
  const s = sessions('working').find((x) => x.screen === id);
  if (!s?.step) return 'agent working';
  const text = s.step.replace(` ${item(id)?.title}`, '');
  return text[0].toLowerCase() + text.slice(1);
}

/** An agent at work as someone to follow: its view is the screen it is on, or all of its screens until it picks one. */
export function guide(id) {
  const a = atWork().find((x) => x.id === id);
  if (!a) return null;
  const on = (item(a.screen) ? [a.screen] : a.screens).map(item);
  const here = on.filter((it) => it.page === on[0].page);
  const b = bounds(here);
  return { id, name: a.chat?.title || a.name, color: 'var(--select)', agent: true, step: a.step, at: here.map((it) => it.id).join(), view: b && { page: here[0].page, ...b, h: here.length > 1 ? b.h : Math.min(b.h, b.w * 1.1) } };
}
