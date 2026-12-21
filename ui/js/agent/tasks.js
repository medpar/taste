import { api, load } from '../api.js';
import { CLOUD } from '../cloud.js';
import { attempt, h, toast } from '../dom.js';
import { record } from '../history.js';
import { S, emit, item, on, select, setPage } from '../store.js';
import { openCompare } from '../canvas/compare.js';
import { reveal } from '../canvas/view.js';

/**
 * Tasks handed to an agent from the canvas: the list the server keeps, what
 * each one is doing, and what can be done about it. The Ask bar (ask.js)
 * starts them and the Tasks tab (panels/tasks.js) lists them.
 */

/** Agents run on the owner's computer, so a shared copy has none of this. */
export const canAsk = () => !CLOUD;
export const agentName = (id) => S.agents?.find((a) => a.id === id)?.name || { claude: 'Claude Code', codex: 'Codex' }[id] || 'Your agent';
export const isLive = (t) => t.status === 'running' || t.status === 'queued';
export const liveTasks = () => S.tasks.filter(isLive);
export const taskOn = (id) => S.tasks.findLast((t) => t.status === 'running' && (t.last?.screen === id || t.targets.some((x) => x.id === id))) || null;

/** What the label of a screen says while an agent works on it. */
export function stepOn(id) {
  const t = taskOn(id);
  if (!t) return null;
  if (!t.last) return 'starting';
  if (t.last.say) return 'thinking';
  const it = item(id);
  const text = it ? t.last.text.replace(` ${it.title}`, '') : t.last.text;
  return text[0].toLowerCase() + text.slice(1);
}

const KEY = 'taste.ask';
let saved = null;
/** The agent, model and scope of the last request, for the next one. */
export function prefs() {
  try {
    saved ||= JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    saved = {};
  }
  const agent = S.agents?.some((a) => a.id === saved.agent) ? saved.agent : S.agents?.[0]?.id || null;
  return { agent, model: saved.agent === agent ? saved.model || '' : '', scope: saved.scope === 'code' ? 'code' : 'designs' };
}
export function setPrefs(patch) {
  saved = { ...prefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {}
}

function put(task) {
  const i = S.tasks.findIndex((t) => t.id === task.id);
  if (i < 0) S.tasks = [...S.tasks, task];
  else S.tasks = S.tasks.with(i, task);
}

/** Starts a request. Resolves with the tasks it became, or null when it did not start. */
export async function ask(body) {
  const r = await attempt(() => api('POST', '/api/tasks', { ...prefs(), page: S.page, ...body }));
  if (!r) return null;
  r.tasks.forEach(put);
  emit('tasks');
  // Several directions are new screens on the page; show them as they appear.
  if (body.directions) await load().catch(() => {});
  return r.tasks;
}

export const stopTask = (t) => attempt(() => api('POST', '/api/tasks/stop', { id: t.id }));
export const replyTask = (t, prompt) => attempt(() => api('POST', '/api/tasks/reply', { id: t.id, prompt }));
const revert = (t, redo) => api('POST', '/api/tasks/undo', { id: t.id, redo });

export async function undoTask(t, redo = false) {
  if (!(await attempt(() => revert(t, redo)))) return;
  const who = `${agentName(t.agent)}’s changes`;
  const [back, gone] = [`Brought back ${who}`, `Undid ${who}`];
  record({ label: who, said: redo ? { undo: gone, redo: back } : { undo: back, redo: gone }, undo: () => revert(t, !redo), redo: () => revert(t, redo) });
  await load().catch(() => {});
}

export const clearTasks = (ids) => attempt(() => api('DELETE', '/api/tasks', { ids }));

/** The screens a task left different, that are still here. */
export const screensOf = (t) => [...new Set((t.changed || []).map((c) => c.screen).filter((id) => id && item(id)))];

/** Goes to a task's screens: the changed ones, or those it is about. */
export function showTask(t) {
  const ids = screensOf(t).length ? screensOf(t) : t.targets.map((x) => x.id).filter(item);
  if (!ids.length) return;
  const slug = item(ids[0]).page;
  if (slug !== S.page) setPage(slug);
  const here = ids.filter((id) => item(id).page === slug);
  requestAnimationFrame(() => (select(here), reveal(here)));
}

/** Before and after, for the first screen the task changed. */
export function compareTask(t) {
  const c = t.changed?.find((x) => x.screen && x.version && item(x.screen));
  if (!c) return showTask(t);
  const slug = item(c.screen).page;
  if (slug !== S.page) setPage(slug);
  requestAnimationFrame(() => (reveal([c.screen]), openCompare(c.screen, { v: c.version })));
}

const firstLine = (s = '') => s.split('\n').find((l) => l.trim())?.replace(/^\s*[-*•]\s+/, '').trim() || '';

function ended(t) {
  const who = agentName(t.agent);
  if (t.changed?.length) record({ label: `${who}’s changes`, undo: () => revert(t, false), redo: () => revert(t, true) });
  if (t.status === 'stopped') return void toast(t.error || (t.changed?.length ? `${who} stopped. ⌘Z undoes what it had changed.` : `${who} stopped.`));
  if (t.status === 'failed') return void toast(`${who} did not finish: ${firstLine(t.error)}`, { error: true });
  const said = firstLine(t.reply) || (t.changed?.length ? 'Done.' : 'Nothing needed to change.');
  const act = t.changed?.some((c) => c.version) ? h('button.toast-link', { onclick: () => compareTask(t) }, 'Compare') : screensOf(t).length ? h('button.toast-link', { onclick: () => showTask(t) }, 'Show') : null;
  toast(h('div', {}, h('b', {}, `${who}: `), said.length > 140 ? `${said.slice(0, 140)}…` : said, ' ', act));
  // Working elsewhere meanwhile? The window's title says it is done until you come back.
  if (document.hidden && !document.title.startsWith('✓')) {
    const was = document.title;
    document.title = `✓ ${was}`;
    document.addEventListener('visibilitychange', () => (document.title = document.title.replace(/^✓ /, '')), { once: true });
  }
}

export function initTasks() {
  if (!canAsk()) return;
  on('task', (m) => {
    if (m.removed) S.tasks = S.tasks.filter((t) => !m.removed.includes(t.id));
    else {
      const was = S.tasks.find((t) => t.id === m.task.id);
      put(m.task);
      // Only another step: the canvas and the panel change that line in place, so a click on them is not lost.
      if (was && was.status === m.task.status && !!was.undone === !!m.task.undone) return emit('task-step', m.task);
      if (m.task.ended && was && !was.ended) ended(m.task);
    }
    emit('tasks');
  });
}
