import { h, isTyping, mount } from '../dom.js';
import { CLOUD } from '../cloud.js';
import { S, counts, on, setPanel } from '../store.js';
import { liveTasks } from '../agent/tasks.js';
import { renderComments } from './comments.js';
import { stepStatus } from './handoff.js';
import { renderInspect } from './inspect.js';
import { renderReview } from './review.js';
import { renderTasks, stepTask } from './tasks.js';

/** The right panel: comments, what your agents are doing, and the design of what is picked, or the review queue while a review is running. */

const TABS = [
  ['comments', 'Comments'],
  ...(CLOUD ? [] : [['tasks', 'Tasks']]),
  ['inspect', 'Inspect'],
];
const RENDER = { comments: renderComments, tasks: renderTasks, inspect: renderInspect };

let right;
let stale = false;
let queued = false;

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    render();
  });
}

/** Redraws the panel. A redraw would throw away what is being typed in it, so it waits for the field to lose focus. */
export function render() {
  if (!right) return;
  if (S.holding || (isTyping() && right.contains(document.activeElement) && !document.activeElement.dataset.redraw)) {
    stale = true;
    return;
  }
  stale = false;
  if (!RENDER[S.panel]) S.panel = 'comments';
  // A redraw of the same tab keeps its scroll, so a change made deep in the design panel stays in view.
  const keep = right.dataset.tab === S.panel ? right.querySelector('.side-scroll')?.scrollTop || 0 : 0;
  right.dataset.tab = S.panel;
  if (S.review) return mount(right, renderReview());
  const count = { comments: counts().open, tasks: liveTasks().length };
  const body = h('div.panel', { role: 'tabpanel' });
  mount(
    right,
    h(
      'div.panel-tabs',
      { role: 'tablist' },
      TABS.map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(S.panel === id), onclick: () => setPanel(id) }, label, count[id] ? ` ${count[id]}` : '')),
    ),
    body,
  );
  RENDER[S.panel](body);
  const scroller = right.querySelector('.side-scroll');
  if (scroller && keep) scroller.scrollTop = keep;
}

export function initRight() {
  right = document.getElementById('right');
  right.addEventListener('focusout', () => stale && setTimeout(() => stale && render()));
  on('state panel review', schedule);
  on('sel', () => {
    if (S.review || S.panel === 'inspect' || S.comment || right.querySelector('.c-item.is-selected') || S.panel === 'comments') schedule();
  });
  on('element', () => S.panel === 'inspect' && !S.review && schedule());
  on('agent', () => S.panel === 'comments' && !S.review && schedule());
  on('agent-step task-step', () => S.panel === 'comments' && !S.review && stepStatus(right));
  on('tasks', () => !S.review && schedule());
  on('task-step', (t) => S.panel === 'tasks' && !S.review && stepTask(right, t));
  // A drag in the panel ends: draw what changed meanwhile.
  addEventListener('pointerup', () => stale && !S.holding && setTimeout(() => stale && render()));
  addEventListener('pointercancel', () => stale && !S.holding && setTimeout(() => stale && render()));
  render();
}
