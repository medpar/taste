import { api, load } from '../api.js';
import { ask as askTask, canAsk } from '../agent/tasks.js';
import { attempt, dialog, h, toast } from '../dom.js';
import { record } from '../history.js';
import { icon } from '../icons.js';
import { S, item, items, select } from '../store.js';
import { sendComments, sendPrefs, target } from '../agent/send-to.js';
import { fit, bounds } from './camera.js';

/**
 * Variations: copies of a screen in a row below it, each trying one direction.
 * The canvas makes the copies; your agent fills them in, or you do. Keep one
 * and it replaces the original.
 */

const MAX = 6;
const HINTS = ['Quieter header', 'Table first', 'Bigger numbers', 'Denser rows', 'Darker sidebar', 'One column'];

export const variantsOf = (id) => items().filter((i) => i.variantOf === id);
const originalOf = (it) => (it.variantOf && item(it.variantOf)) || it;

/** Shows the original and its variants together. */
function show(id) {
  const all = [item(id), ...variantsOf(id)].filter(Boolean);
  select(all.map((i) => i.id));
  fit(bounds(all), { pad: 96 });
}

async function make(base, labels) {
  const r = await attempt(() => api('POST', '/api/variants', { item: base.id, labels: labels.length ? labels : undefined, count: labels.length ? undefined : 2 }));
  if (!r) return null;
  await load().catch(() => {});
  record({
    label: 'variants',
    undo: () => api('DELETE', '/api/items', { ids: r.made.map((v) => v.id) }),
    redo: () => api('POST', '/api/variants', { item: base.id, labels }),
  });
  show(base.id);
  return r.made;
}

/** The request your agent gets, as a comment on the original. */
function brief(made, named) {
  const files = made.map((v) => `${v.id.split('/').pop()}${named ? ` ("${v.label}")` : ''}`).join(', ');
  return named
    ? `Try these directions, one in each copy below this screen: ${files}. Change only the copies; I'll keep one.`
    : `Try ${made.length} different directions for this screen, one in each copy below: ${files}. Put a short label="..." in each one's first line. Change only the copies; I'll keep one.`;
}

/** The dialog: what each variant tries, then your agent makes them or you get empty copies. */
export function variationsDialog(id) {
  const base = originalOf(item(id));
  if (!base || (base.kind !== 'html' && base.kind !== 'jsx')) return toast('Variations are made of drafts. Fork a live screen first.');
  const list = h('div.var-list');
  const field = (i) => {
    const input = h('input.input', { placeholder: `${HINTS[i % HINTS.length]}`, 'aria-label': `What variant ${i + 1} tries`, spellcheck: true });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault(), ask();
    });
    return h('label.var-row', {}, h('span', {}, String(i + 1)), input);
  };
  const addRow = () => {
    if (list.children.length >= MAX) return;
    list.append(field(list.children.length));
    more.disabled = list.children.length >= MAX;
    list.lastChild.querySelector('input').focus();
  };
  const more = h('button.btn.btn-line', { onclick: addRow }, icon('plus'), 'Another');
  list.append(field(0), field(1));
  const labels = () => [...list.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean);
  const to = target();
  const d = dialog(
    `Variations of ${base.title}`,
    h('p', {}, 'Say what each one should try, in a few words. Each becomes a copy below the screen, so you can compare them side by side and keep one.'),
    list,
    more,
    h(
      'div.dialog-actions',
      {},
      h('button.btn.btn-line', { onclick: copies, style: { marginRight: 'auto' }, title: 'Make the copies and change them yourself' }, 'Just make copies'),
      h('button.btn', { onclick: () => d.close() }, 'Cancel'),
      h('button.btn.btn-solid', { onclick: ask, title: to.kind === 'background' ? 'Starts one agent in the background on each copy' : to.chat ? 'Goes to your chat as a comment' : 'Waits as a comment until your chat listens' }, 'Ask your agent'),
    ),
  );

  async function copies() {
    d.close();
    const made = await make(base, labels());
    if (made) toast(`${made.length} copies below ${base.title}. Change them, then keep one.`);
  }

  async function ask() {
    const named = labels();
    d.close();
    // It goes where your comments go: to your chat as one, or to agents in the background, one on each copy.
    if (canAsk() && target().kind === 'background') {
      const { agent, model, scope } = sendPrefs();
      const prompt = named.length ? 'Redesign this screen in the direction you are given.' : 'Try another direction for this screen: a different layout or emphasis, with the same content.';
      if (await askTask({ prompt, targets: [{ id: base.id }], directions: named.length ? named : 2, agent, model, scope })) show(base.id);
      return;
    }
    const made = await make(base, named);
    if (!made) return;
    const c = await attempt(() => api('POST', '/api/comments', { item: base.id, body: brief(made, named.length > 0) }));
    if (!c) return;
    await sendComments([c.id]);
    await load().catch(() => {});
  }
}

/** Keeps a variant: it replaces the original, and the variants go to the trash. ⌘Z brings everything back. */
export async function keepVariant(id) {
  const it = item(id);
  if (!it?.variantOf) return;
  const r = await attempt(() => api('POST', '/api/variants/keep', { item: id }));
  if (!r) return;
  await load().catch(() => {});
  select([r.id]);
  record({
    label: 'keep',
    undo: async () => {
      await api('POST', '/api/versions/restore', { item: r.id, v: r.kept });
      await api('POST', '/api/restore', r.trash);
    },
    redo: () => api('POST', '/api/variants/keep', { item: id }),
  });
  toast(`Kept ${it.title}. ⌘Z brings the others back.`);
}

export { show as showVariants };
