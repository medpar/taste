import { CLOUD } from '../cloud.js';
import { P, follow } from '../collab/presence.js';
import { h } from '../dom.js';
import { closeMenu } from '../menu.js';
import { S, comment, on } from '../store.js';
import { atWork, listening } from './at-work.js';
import { plural, sections, spell } from './rows.js';
import { chatName, sendPrefs } from './send-to.js';

/**
 * The agents, in detail: who works, on what, on which screen and from where,
 * with a way to follow each. The AI circle in the toolbar and the foot of the
 * Comments tab open it; it stays right as they work. What is in it is in rows.js.
 */

let pop = null; // {el, anchor, sig, close}

/** What the list is made of, without what changes at every step: that is put in place, so a click is never lost to a redraw. */
const signature = () => JSON.stringify([atWork().map(({ step, task, ...a }) => [a, a.comments.map((id) => comment(id)?.status)]), listening(), P.following, S.tasks.filter((t) => t.status === 'queued').length, sendPrefs(), S.agents.length, S.agent?.pending?.count]);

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

const doing = (busy) => busy.map((a) => `${a.task ? `Background, ${a.name}` : a.chat ? `Chat “${chatName(a)}”` : a.name}: ${a.step}`).join('\n');

/** The AI circle in the toolbar: it breathes while an agent works, and is still while one only listens. */
export function agentAvatar() {
  const busy = atWork();
  const idle = listening();
  if (!busy.length && !idle.length) return null;
  const say = busy.length ? doing(busy) : `Chat “${chatName(idle[0])}” is listening`;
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
    if (el) el.title = doing(atWork());
  });
}
