import { api, load } from '../api.js';
import { attempt, h } from '../dom.js';
import { record } from '../history.js';
import { emit, items, page } from '../store.js';
import { sendComments } from './handoff.js';
import { isFolded, sectionHead } from './outline.js';

/**
 * The page's brief, in the left panel: what the page is for, who uses it and
 * the direction. It is taste/pages/<page>/brief.md, and agents read it before
 * they design on the page.
 */

let editing = null; // {page, draft, caret, focused}

function start(p) {
  editing = { page: p.slug, draft: p.brief || '', caret: (p.brief || '').length, focused: true };
  emit('brief');
}

async function save(p, text) {
  editing = null;
  const before = p.brief || '';
  if (text.trim() === before.trim()) return emit('brief');
  const put = (t) => api('PUT', '/api/brief', { page: p.slug, text: t }).then(() => load().then(() => true));
  if (!(await attempt(() => put(text)))) return;
  record({ label: 'brief', undo: () => put(before), redo: () => put(text) });
}

function editor(p) {
  const ta = h('textarea.textarea.brief-edit', {
    rows: 5,
    value: editing.draft,
    placeholder: 'Who uses this page, for what, and the direction. A few short lines.',
    'aria-label': `Brief of ${p.title}`,
    spellcheck: true,
    oninput: (e) => {
      editing.draft = e.target.value;
      editing.caret = e.target.selectionStart;
      grow(e.target);
    },
  });
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ta.blur();
    if (e.key === 'Escape') {
      editing = null;
      emit('brief');
    }
  });
  // A redraw of the panel replaces the field; only a real blur saves.
  ta.addEventListener('blur', () => setTimeout(() => ta.isConnected && editing && save(p, ta.value)));
  if (editing.focused)
    requestAnimationFrame(() => {
      grow(ta);
      ta.focus();
      ta.setSelectionRange(editing.caret, editing.caret);
    });
  return [ta, h('p.brief-hint', {}, 'Saved when you click away. ⌘↵ saves, Esc cancels.')];
}

function grow(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight + 2, innerHeight * 0.4)}px`;
}

function askAgent(p) {
  return sendComments([], `Write a brief for the ${p.title} page in taste/pages/${p.slug}/brief.md: a few short lines on who uses it, for what, and the direction, drawn from its references and notes (\`taste refs ${p.slug}\`). Keep it plain; I will edit it on the canvas.`);
}

/** The brief block for the page in view. */
export function briefBlock(redraw) {
  const p = page();
  if (!p) return null;
  const head = sectionHead('brief', 'Brief', redraw);
  if (isFolded('brief')) return h('div.brief', {}, head);
  if (editing && editing.page !== p.slug) editing = null;
  const refs = items().some((i) => i.kind === 'image' || i.kind === 'note');
  let body;
  if (editing) body = editor(p);
  else if (p.brief) body = h('button.brief-text', { title: 'Edit the brief', onclick: () => start(p) }, p.brief);
  else
    body = h(
      'div.brief-empty',
      {},
      h('p', {}, 'Who is this page for, and what direction should it take? Your agent reads the brief before it designs here.'),
      h('div', {}, h('button.btn.btn-line', { onclick: () => start(p) }, 'Write a brief'), refs ? h('button.btn.btn-line', { onclick: () => askAgent(p), title: 'Your agent drafts it from the references on this page' }, 'Ask your agent') : null),
    );
  return h('div.brief', {}, head, body);
}
