import { add, h, menu } from '../dom.js';
import { icon } from '../icons.js';
import { S, emit, item } from '../store.js';
import { api } from '../api.js';
import { ago, prose } from '../threads.js';
import { openAsk } from '../agent/ask.js';
import { agentName, ask, clearTasks, compareTask, isLive, liveTasks, replyTask, screensOf, showTask, stopTask, undoTask } from '../agent/tasks.js';
import { saveRecipeDialog } from '../agent/recipes.js';

/**
 * The Tasks tab: what you asked your agents for, newest first. A running one
 * says what it is doing; one that ended says what it did, and can be
 * compared, undone or answered.
 */

const STATE = { queued: 'Waiting for its turn', running: 'Working', done: 'Done', failed: 'Did not finish', stopped: 'Stopped' };
const open = new Map(); // id -> its steps, while they are shown
let replying = null;
let ticker = 0;

const spell = (t) => {
  const s = Math.max(0, Math.round(((t.ended ? Date.parse(t.ended) : Date.now()) - Date.parse(t.started)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 && s < 600 ? ` ${s % 60} s` : ''}`;
};

const about = (t) => {
  const names = t.targets.map((x) => item(x.id)?.title || x.title);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ') || S.pages.find((p) => p.slug === t.page)?.title || '';
};

const title = (t) => t.prompt.split('\n')[0] || `${t.comments?.length || 0} comment${t.comments?.length === 1 ? '' : 's'}`;

function changedLine(t) {
  if (!t.changed?.length) return null;
  const n = (how) => t.changed.filter((c) => c.screen && c.how === how).length;
  const others = t.changed.filter((c) => !c.screen).length;
  const parts = [n('changed') && `${n('changed')} changed`, n('added') && `${n('added')} new`, n('removed') && `${n('removed')} removed`, others && `${others} ${t.changed.length > others ? 'other ' : ''}file${others > 1 ? 's' : ''}`].filter(Boolean);
  return parts.join(', ');
}

/** The steps so far, asked for when shown: a long list the canvas does not need otherwise. */
async function toggleSteps(t) {
  if (open.has(t.id)) open.delete(t.id);
  else {
    open.set(t.id, null);
    await refreshSteps(t.id);
  }
  emit('tasks');
}
const refreshSteps = async (id) => {
  const r = await api('GET', `/api/tasks?id=${id}`).catch(() => null);
  if (open.has(id) && r) open.set(id, r.task.steps);
};

const stepsList = (steps) => h('ol.tk-steps', {}, (steps || []).map((s) => h('li', { class: s.say ? 'is-said' : '' }, s.text, s.n > 1 ? h('small', {}, ` × ${s.n}`) : null)));

function more(e, t) {
  menu(e.currentTarget, [
    { label: 'Ask again', run: () => ask({ prompt: t.prompt, targets: t.targets, comments: t.comments, files: t.files, refs: t.refs }), disabled: isLive(t) },
    { label: 'Edit and ask', run: () => openAsk(t.prompt) },
    t.prompt && { label: 'Save as a recipe…', run: () => saveRecipeDialog({ prompt: t.prompt, on: t.targets.length ? 'screen' : 'any', scope: t.scope }) },
    '-',
    { label: 'Remove from the list', run: () => clearTasks([t.id]), disabled: isLive(t) },
    { label: 'Clear every finished task', run: () => clearTasks(), disabled: !S.tasks.some((x) => x.ended) },
  ]);
}

function replyBox(t) {
  const text = h('textarea.textarea', { rows: 2, placeholder: `Tell ${agentName(t.agent)} what to change`, 'aria-label': 'Reply' });
  const send = async () => {
    if (!text.value.trim()) return text.focus();
    const v = text.value;
    text.blur();
    if (await replyTask(t, v)) replying = null;
    emit('tasks');
  };
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), send());
    if (e.key === 'Escape') (text.blur(), (replying = null), emit('tasks'));
  });
  requestAnimationFrame(() => text.focus());
  return h('div.tk-reply', {}, text, h('button.btn.btn-solid', { onclick: send }, 'Send'));
}

const metaOf = (t) => [about(t), agentName(t.agent) + (t.model ? `, ${t.model}` : ''), t.started ? spell(t) : null, t.ended ? ago(t.ended).replace(/^now$/, 'just now') : null].filter(Boolean).join(' · ');

function row(t) {
  const live = isLive(t);
  const shown = open.has(t.id);
  const can = screensOf(t).length || t.targets.some((x) => item(x.id));
  const compare = !t.undone && t.changed?.some((c) => c.version && item(c.screen));
  return h(
    'article.tk',
    { class: `is-${t.status}${t.undone ? ' is-undone' : ''}`, 'data-task': t.id },
    h(
      'div.tk-head',
      {},
      h('span.tk-dot', { title: STATE[t.status] }),
      h('button.tk-title', { title: can ? 'Show it on the canvas' : t.prompt, onclick: () => showTask(t) }, title(t)),
      live ? h('button.icon-btn', { title: 'Stop', 'aria-label': 'Stop', onclick: () => stopTask(t) }, icon('stop', 12)) : h('button.icon-btn', { title: 'More', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: (e) => more(e, t) }, icon('more', 14)),
    ),
    h('div.tk-meta', {}, metaOf(t)),
    live
      ? h('button.tk-now', { 'aria-expanded': String(shown), title: 'Every step', onclick: () => toggleSteps(t) }, h('span', {}, t.status === 'queued' ? STATE.queued : t.last?.text || 'Starting'), icon('down', 11))
      : t.error
        ? h('p.tk-error', {}, t.error)
        : null,
    shown ? stepsList(open.get(t.id)) : null,
    t.reply ? h('div.tk-said', {}, prose(t.reply)) : null,
    live
      ? null
      : h(
          'div.tk-foot',
          {},
          t.changed?.length ? h('span.tk-changed', {}, t.undone ? 'Undone' : changedLine(t)) : null,
          compare ? h('button.link', { onclick: () => compareTask(t), title: 'Before and after' }, 'Compare') : null,
          t.changed?.length ? h('button.link', { onclick: () => undoTask(t, !!t.undone), title: t.undone ? 'Put its changes back' : 'Put the designs back as they were. Code it changed is in git.' }, t.undone ? 'Redo' : 'Undo') : null,
          h('button.link', { onclick: () => ((replying = replying === t.id ? null : t.id), emit('tasks')) }, 'Reply'),
          t.steps > 1 ? h('button.link', { onclick: () => toggleSteps(t) }, shown ? 'Hide steps' : `${t.steps} steps`) : null,
        ),
    replying === t.id && !live ? replyBox(t) : null,
  );
}

/** One more step of a running task, or one more second: its lines change in place. */
export function stepTask(root, t) {
  const el = root.querySelector(`.tk[data-task="${t.id}"]`);
  if (!el) return;
  el.querySelector('.tk-meta').textContent = metaOf(t);
  const now = el.querySelector('.tk-now span');
  if (now && t.last && now.textContent !== t.last.text) now.textContent = t.last.text;
  if (open.has(t.id) && open.get(t.id)?.length !== t.steps)
    refreshSteps(t.id).then(() => {
      const list = el.querySelector('.tk-steps');
      if (!list || !open.get(t.id)) return;
      const next = stepsList(open.get(t.id));
      list.replaceChildren(...next.children);
      list.scrollTop = list.scrollHeight;
    });
}

export function renderTasks(el) {
  const list = [...S.tasks].reverse();
  clearInterval(ticker);
  if (liveTasks().length) ticker = setInterval(() => (el.isConnected && liveTasks().length ? document.hidden || liveTasks().forEach((t) => t.started && stepTask(el, t)) : clearInterval(ticker)), 1000);
  add(
    el,
    h(
      'div.side-scroll.tk-list',
      {},
      list.length
        ? list.map(row)
        : h('div.empty', {}, h('b', {}, 'No tasks yet'), S.agents.length ? 'Pick a screen or an element, press A and say what you want. Your agent starts at once, and you see its work here and on the canvas.' : 'With Claude Code or Codex on this computer, you can start one from here: pick a screen, press A and say what you want.'),
    ),
    h('div.panel-foot', {}, h('button.btn.btn-solid', { onclick: () => openAsk(), title: 'Ask your agent  A' }, 'Ask your agent', h('kbd', {}, 'A'))),
  );
}
