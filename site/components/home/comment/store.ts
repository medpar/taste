'use client';

import { useSyncExternalStore } from 'react';
import { still } from '../motion';
import { readComment } from './agent';
import { diffOf, nameOf, type Line } from './element';

export interface Thread {
  id: number; el: HTMLElement; name: string; say: string;
  state: 'work' | 'done' | 'lost' | 'undone';
  said: string[]; lines: Line[]; before: { css: string; text: string | null };
}
interface State { picking: boolean; target: HTMLElement | null; open: number | null; threads: Thread[] }

/** The comments left on this page. Nothing is sent or kept: a reload starts clean. */
let state: State = { picking: false, target: null, open: null, threads: [] };
const START = state;
const heard = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  heard.forEach((tell) => tell());
};
const change = (id: number, next: Partial<Thread>) => set({ threads: state.threads.map((t) => (t.id === id ? { ...t, ...next } : t)) });

export const useComments = () => useSyncExternalStore((tell) => (heard.add(tell), () => heard.delete(tell)), () => state, () => START);
export const pick = (on: boolean) => set({ picking: on, target: null, open: on ? null : state.open });
export const target = (el: HTMLElement | null) => set({ target: el, open: null });
export const close = () => set({ target: null, open: null, picking: false });

const GLIDE = 'color 300ms ease, background-color 300ms ease, border-radius 300ms ease, rotate 460ms cubic-bezier(.23,1,.32,1), opacity 300ms ease, box-shadow 300ms ease';

/** Writes styles on an element. A new size plays as a scale, so the page lays out once. */
function apply(el: HTMLElement, styles: Record<string, string>) {
  const size = Number.parseFloat(getComputedStyle(el).fontSize);
  el.style.transition = GLIDE;
  if (styles.rotate && getComputedStyle(el).display === 'inline') el.style.display = 'inline-block';
  for (const [prop, value] of Object.entries(styles)) el.style.setProperty(prop, value);
  const now = Number.parseFloat(getComputedStyle(el).fontSize);
  if (now !== size && !still()) {
    el.animate([{ transform: `scale(${size / now})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 460, easing: 'cubic-bezier(.23,1,.32,1)' });
  }
  // The frame around the element is measured again once it has settled.
  setTimeout(() => set({}), 480);
}

/** What this page's comments wrote on the element so far, for the "before" side of the diff. */
const written = new WeakMap<HTMLElement, Record<string, string>>();

export function undo(id: number) {
  const thread = state.threads.find((t) => t.id === id);
  if (!thread) return;
  // Later comments on the same element built on this one, so they go with it.
  for (const later of state.threads) if (later.id >= id && later.el === thread.el && later.state === 'done') change(later.id, { state: 'undone', said: ['Put it back as it was'] });
  thread.el.style.cssText = thread.before.css;
  thread.el.style.transition = GLIDE;
  if (thread.before.text !== null) thread.el.textContent = thread.before.text;
  written.delete(thread.el);
}

export function undoAll() {
  for (const thread of [...state.threads].reverse()) if (thread.state === 'done') undo(thread.id);
  set({ threads: [], open: null });
}

const plain = (el: HTMLElement) => [...el.childNodes].every((node) => node.nodeType === Node.TEXT_NODE);

export function send(el: HTMLElement, say: string) {
  const id = (state.threads.at(-1)?.id ?? 0) + 1;
  const before = { css: el.style.cssText, text: plain(el) ? el.textContent : null };
  set({ picking: false, target: null, open: id, threads: [...state.threads, { id, el, name: nameOf(el), say, state: 'work', said: [], lines: [], before }] });
  setTimeout(() => {
    const edit = readComment(say, el);
    if (!edit) {
      change(id, { state: 'lost', said: ['This script knows size, colour, corners, angle, type and removing', 'Your own agent reads the whole sentence'] });
      return;
    }
    if (edit.undo) {
      const last = state.threads.findLast((t) => t.state === 'done' && t.el === el) ?? state.threads.findLast((t) => t.state === 'done');
      if (last) undo(last.id);
      change(id, { state: 'undone', said: [last ? 'Put it back as it was' : 'Nothing to undo yet'] });
      return;
    }
    if (edit.text !== undefined && before.text === null) {
      change(id, { state: 'lost', said: ['There is more than text in there', 'Pick just the words'] });
      return;
    }
    const had = written.get(el) ?? {};
    const lines = diffOf(el, edit.styles, had, edit.text, before.text ?? undefined, edit.remove);
    if (edit.remove) {
      el.style.transition = GLIDE;
      el.style.opacity = '0';
      setTimeout(() => (el.style.display = 'none'), still() ? 0 : 300);
    } else if (edit.text !== undefined) {
      el.textContent = edit.text;
    } else {
      apply(el, edit.styles);
      written.set(el, { ...had, ...edit.styles });
    }
    change(id, { state: 'done', said: edit.said, lines });
  }, still() ? 120 : 850);
}
