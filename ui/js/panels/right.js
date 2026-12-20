import { h, isTyping, mount } from '../dom.js';
import { S, counts, on, setPanel } from '../store.js';
import { renderComments } from './comments.js';
import { renderInspect } from './inspect.js';
import { renderReview } from './review.js';

/** The right panel: comments and the design of what is picked, or the review queue while a review is running. */

const TABS = [
  ['comments', 'Comments'],
  ['inspect', 'Inspect'],
];
const RENDER = { comments: renderComments, inspect: renderInspect };

let right;
let stale = false;

/** Redraws the panel. A redraw would throw away what is being typed in it, so it waits for the field to lose focus. */
export function render() {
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
  const open = counts().open;
  const body = h('div.panel', { role: 'tabpanel' });
  mount(
    right,
    h(
      'div.panel-tabs',
      { role: 'tablist' },
      TABS.map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(S.panel === id), onclick: () => setPanel(id) }, label, id === 'comments' && open ? ` ${open}` : '')),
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
  on('state sel panel review element agent', render);
  // A drag in the panel ends: draw what changed meanwhile.
  addEventListener('pointerup', () => stale && !S.holding && setTimeout(() => stale && render()));
  render();
}
