import { appendToScreen, duplicateElement, insertElement, moveElements, removeElements, replaceElement } from '../core/elements.js';
import { attrOf, editElement, openDraft, tagEnd } from '../core/source.js';
import { TasteError } from '../core/util.js';
import { list, resolve, screenOf } from './nodes.js';
import { call, ifOpen } from './remote.js';

/**
 * Changing screens element by element: what the write tools of the MCP do.
 * Every target is resolved against a render first, then the edits are made
 * from the end of the file backwards, so one edit never moves the offset of
 * the next. Each result names the element by its new `@line:offset`.
 */

const draftOf = (project, item) => {
  const it = screenOf(project, item);
  if (it.kind === 'live') throw new TasteError(`${it.id} is a live screen: it shows the running app. Fork it (taste_fork) to get a draft you can edit, or change the app's code.`);
  return it;
};

/** Shows the "agent is working" mark on the open canvas, when one is open. */
export async function working(project, ids, on = true) {
  try {
    return await ifOpen(project, (url) => call(url, 'POST', '/api/working', { ids, on }));
  } catch {
    return null;
  }
}

function refAt(src, at) {
  let ln = 1;
  for (let j = src.indexOf('\n'); j >= 0 && j < at; j = src.indexOf('\n', j + 1)) ln++;
  return `@${ln}:${at}`;
}

/** Applies one change per target, last in the file first. */
async function each(project, item, nodes, fn, { all = false } = {}) {
  const it = draftOf(project, item);
  const targets = await resolve(project, it.id, list(nodes), { all });
  if (!targets.length) throw new TasteError('Name at least one element.');
  const seen = new Set();
  const order = targets.filter((t) => !seen.has(t.at) && seen.add(t.at)).sort((a, b) => b.at - a.at);
  working(project, [it.id]);
  const done = [];
  for (const t of order) done.push({ t, r: fn(it.id, t) });
  return { it, done };
}

/**
 * Sets inline styles on elements. `updates` is a list of `{nodes, styles}`;
 * a style value of null or "" removes the property. Works on HTML and JSX.
 */
export async function updateStyles(project, { item, updates = [] }) {
  const out = [];
  for (const u of updates) {
    const { it, done } = await each(project, item, u.nodes, (id, t) => editElement(project, id, { at: t.at, tag: t.tag, style: u.styles || {} }), { all: u.all });
    out.push(`${done.length} element${done.length === 1 ? '' : 's'} in ${it.id}: ${Object.entries(u.styles || {}).map(([k, v]) => `${k}: ${v ?? '(removed)'}`).join('; ')}`);
  }
  return out.join('\n');
}

/** Replaces the text of elements. Pass `html` instead of `text` for rich text (spans, links, line breaks). */
export async function setText(project, { item, updates = [] }) {
  const out = [];
  for (const u of updates) {
    const edit = u.html != null ? { html: u.html } : { text: u.text ?? '' };
    const { it, done } = await each(project, item, u.nodes ?? u.node, (id, t) => editElement(project, id, { at: t.at, tag: t.tag, ...edit }));
    out.push(`${it.id}: ${done.map((d) => d.t.ref).join(', ')} now reads "${String(u.text ?? u.html).slice(0, 60)}"`);
  }
  return out.join('\n');
}

/** Renames layers: the `layer-name` (JSX) or `data-layer` (HTML) attribute. An empty name removes it. */
export async function rename(project, { item, updates = [] }) {
  const out = [];
  for (const u of updates) {
    const { it } = await each(project, item, u.node, (id, t) => {
      const { src, jsx } = openDraft(project, id);
      const head = src.slice(t.at, tagEnd(src, t.at));
      const attr = attrOf(head, 'layer-name') != null || (jsx && attrOf(head, 'data-layer') == null) ? 'layer-name' : 'data-layer';
      return editElement(project, id, { at: t.at, tag: t.tag, attrs: { [attr]: u.name || null } });
    });
    out.push(`${it.id} ${u.node} → "${u.name}"`);
  }
  return out.join('\n');
}

/** Sets or removes other attributes: href, src, alt, id, aria-*, data-*. */
export async function setAttributes(project, { item, nodes, attrs = {} }) {
  const { it, done } = await each(project, item, nodes, (id, t) => editElement(project, id, { at: t.at, tag: t.tag, attrs }));
  return `${done.length} element${done.length === 1 ? '' : 's'} in ${it.id}: ${Object.entries(attrs).map(([k, v]) => `${k}=${v ?? '(removed)'}`).join(' ')}`;
}

export async function remove(project, { item, nodes }) {
  const it = draftOf(project, item);
  const targets = await resolve(project, it.id, list(nodes));
  if (!targets.length) throw new TasteError('Name at least one element.');
  const seen = new Set();
  const unique = targets.filter((t) => !seen.has(t.at) && seen.add(t.at));
  working(project, [it.id]);
  removeElements(project, it.id, { from: unique });
  const ordered = [...unique].sort((a, b) => a.at - b.at);
  return `Removed ${ordered.length} element${ordered.length === 1 ? '' : 's'} from ${it.id}: ${ordered.map((t) => t.ref).join(', ')}`;
}

/** Copies elements, each right after itself. Returns the new elements' references. */
export async function duplicate(project, { item, nodes }) {
  const copies = [];
  const { it } = await each(project, item, nodes, (id, t) => {
    const r = duplicateElement(project, id, t);
    // A copy made later sits earlier in the file and pushes the copies made before it down.
    const grew = openDraft(project, id).src.length - r.previous.length;
    for (const c of copies) if (c.at >= r.at) c.at += grew;
    copies.push({ from: t.ref, at: r.at });
    return r;
  });
  const { src } = openDraft(project, it.id);
  return [it.id, ...copies.reverse().map((c) => `${c.from} → copy at ${refAt(src, c.at)}`)].join('\n');
}

/**
 * Moves elements next to another one (`before` / `after`) or into it
 * (`into`, as its last children). Elements keep their markup.
 */
export async function move(project, { item, nodes, before, after, into }) {
  const it = draftOf(project, item);
  const dest = before ?? after ?? into;
  if (!dest) throw new TasteError('Say where: before, after or into another element.');
  const [to, ...from] = await resolve(project, it.id, [dest, ...list(nodes)]);
  working(project, [it.id]);
  const r = moveElements(project, it.id, { from, to, where: before ? 'before' : after ? 'after' : 'inside' });
  const { src } = openDraft(project, it.id);
  return `Moved ${from.length} element${from.length === 1 ? '' : 's'} ${before ? 'before' : after ? 'after' : 'into'} ${dest} in ${it.id}; the first now starts at ${refAt(src, r.at)}.`;
}

/**
 * Writes new markup: inside an element (last child), before or after it, in
 * its place (`replace`), or at the screen's top level when no node is named.
 * Use the screen's own language: HTML for .html drafts, JSX for .tsx drafts.
 */
export async function write(project, { item, node, where = 'inside', code }) {
  const it = draftOf(project, item);
  const markup = String(code || '').trim();
  if (!markup.startsWith('<')) throw new TasteError('Write markup that starts with an element.');
  working(project, [it.id]);
  let r;
  if (!node) {
    if (it.kind === 'jsx') {
      const [root] = await resolve(project, it.id, ['#root > *']);
      r = insertElement(project, it.id, { at: root.at, tag: root.tag, html: markup, where: 'inside' });
    } else r = appendToScreen(project, it.id, { html: markup });
  } else {
    const [t] = await resolve(project, it.id, [node]);
    r = where === 'replace' ? replaceElement(project, it.id, { ...t, html: markup }) : insertElement(project, it.id, { at: t.at, tag: t.tag, html: markup, where });
  }
  const { src } = openDraft(project, it.id);
  return `Wrote ${markup.split('\n').length} line${markup.split('\n').length === 1 ? '' : 's'} into ${it.id}${r.at != null ? `; it starts at ${refAt(src, r.at)}` : ''}. Check it with taste_screenshot.`;
}
