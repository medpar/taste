import path from 'node:path';
import { counts, createComment, describeAnchor, digest, getComment, listComments, replyComment, replyHint, updateComment } from '../core/comments.js';
import { fileLines, imageFiles, refLines } from '../core/attachments.js';
import { resolveItem } from '../core/project.js';
import { designChanges } from '../core/changes.js';
import { allTokens, listSets } from '../core/tokens/store.js';
import { TasteError } from '../core/util.js';
import { running } from '../server/daemon.js';
import { pagesOf } from '../server/state.js';

/** Operations on the review loop. Each returns text an agent can read as it is. */

export async function status(project) {
  const urlP = running(project.root);
  const pages = pagesOf(project);
  const comments = listComments(project);
  const k = counts(comments);
  const url = await urlP;
  const open = new Map();
  for (const c of comments) if (c.status === 'open') open.set(c.item, (open.get(c.item) || 0) + 1);
  const lines = [
    `${project.name}: ${path.relative(process.cwd(), project.root) || '.'}/  (canvas ${url || 'not open; run `taste open`'})`,
    `comments: ${k.open} open, ${k.addressed} addressed, ${k.closed} closed    tokens: ${allTokens(project).length} in ${listSets(project).length} set(s)`,
  ];
  for (const p of pages) {
    lines.push('', `${p.slug} (${p.items.length})`);
    for (const it of p.items) {
      const size = it.kind === 'note' || it.kind === 'image' ? '' : String(it.w);
      lines.push(`  ${it.id.padEnd(44)} ${it.kind.padEnd(5)} ${size.padEnd(5)}${open.get(it.id) ? ` ${open.get(it.id)} open` : ''}${it.changed ? ' changed' : ''}`.trimEnd());
    }
  }
  if (!pages.length) lines.push('', 'No pages yet. Create taste/pages/<page>/<screen>.html, or run `taste add live <page> <route>`.');
  return lines.join('\n');
}

/**
 * Comments, filtered: by status, page, screen, author (who started the
 * thread or anyone who wrote in it), text, newest first, and paged.
 */
export function comments(project, { status: st = 'open', page, item, author, participant, search, sort = 'page', limit, offset = 0, json, images = false } = {}) {
  const all = listComments(project);
  let list = st === 'todo' ? all.filter((c) => c.status === 'open') : st === 'all' || !st ? all : all.filter((c) => c.status === st);
  if (page) list = list.filter((c) => c.item?.startsWith(page + '/'));
  if (item) list = list.filter((c) => c.item === item || c.item?.includes(item));
  if (author) list = list.filter((c) => c.author === author);
  if (participant) list = list.filter((c) => c.author === participant || (c.thread || []).some((m) => m.by === participant));
  if (search) {
    const q = search.toLowerCase();
    list = list.filter((c) => [c.body, ...(c.thread || []).map((m) => m.text)].some((t) => (t || '').toLowerCase().includes(q)));
  }
  if (sort === 'created' || sort === 'updated') list = [...list].sort((a, b) => String(b[sort]).localeCompare(String(a[sort])));
  const total = list.length;
  if (limit) list = list.slice(offset, offset + limit);
  if (json) return JSON.stringify(list, null, 2);
  const more = total > offset + list.length ? `\n(${total - offset - list.length} more: pass offset ${offset + list.length})` : '';
  const text = digest(project, list, { all }) + more;
  // An agent that can see images gets the pasted screenshots with the text.
  return images ? { text, images: imageFiles(project, list) } : text;
}

/** One comment with its whole thread. */
export function thread(project, { id }) {
  const c = getComment(project, id);
  const where = describeAnchor(c.anchor);
  const lines = [`${c.id}  ${c.status}  on ${c.item}  by ${c.author}  ${c.created}`, ...(where.trim() ? [`  ${where}`] : []), '', c.body, ...fileLines(c.files, ''), ...refLines(c.refs, describeAnchor, '')];
  for (const m of c.thread || []) lines.push('', `${m.by}  ${m.at}${m.status ? `  → ${m.status}` : ''}`, m.text, ...fileLines(m.files, ''), ...refLines(m.refs, describeAnchor, ''));
  return lines.join('\n');
}

/** Everyone who wrote in a comment thread, with how many threads they started and replied in. */
export function authors(project) {
  const by = new Map();
  for (const c of listComments(project)) {
    const a = by.get(c.author) || { started: 0, replied: 0 };
    a.started++;
    by.set(c.author, a);
    for (const who of new Set((c.thread || []).map((m) => m.by))) {
      const b = by.get(who) || { started: 0, replied: 0 };
      b.replied++;
      by.set(who, b);
    }
  }
  return [...by].map(([name, n]) => `${name}  started ${n.started}, replied in ${n.replied}`).join('\n') || 'No comments yet.';
}

const each = (ids, fn) => {
  if (!ids?.length) throw new TasteError('Give at least one comment id, for example c12.');
  return ids.map(fn);
};

/** The agent says a comment is done. The person still has to close it. */
export function address(project, { ids, text }) {
  if (!text?.trim()) throw new TasteError('Say what you changed: taste address c12 "- Made the button secondary".');
  const done = each(ids, (id) => replyComment(project, id, { by: 'agent', text, status: 'addressed' }));
  return `${done.map((c) => c.id).join(', ')} marked as addressed. Waiting for review.${replyHint(text)}`;
}

export function reply(project, { id, text, by = 'agent' }) {
  if (!text?.trim()) throw new TasteError('A reply needs some text.');
  return `Replied on ${replyComment(project, id, { by, text }).id}.${by === 'agent' ? replyHint(text) : ''}`;
}

export function setStatus(project, { ids, status: st, text, by = 'you' }) {
  const done = each(ids, (id) => (text ? replyComment(project, id, { by, text, status: st }) : updateComment(project, id, { status: st })));
  return `${done.map((c) => c.id).join(', ')}: ${st}.`;
}

/** A comment written by an agent: a question or a note for the person, pinned to a screen. */
export function comment(project, { ref, text, selector }) {
  const item = resolveItem(project, ref);
  const c = createComment(project, { item: item.id, body: text, author: 'agent', anchor: selector ? { selector } : {} });
  return `${c.id} added on ${item.id}.`;
}

/**
 * What the person changed in the designs since a commit: the edits an agent
 * brings into the codebase, read next to the open comments.
 */
export function changes(project, { since, item, json } = {}) {
  const r = designChanges(project, { since, item });
  if (json) return JSON.stringify(r, null, 2);
  if (!r.files.length) return `Nothing changed in taste/ since ${r.head}.`;
  const what = (f) => (f.id ? `${f.kind === 'jsx' ? 'JSX' : f.kind === 'html' ? 'HTML' : f.kind} ${f.kind === 'note' || f.kind === 'image' ? '' : 'screen'}`.trim() : f.kind === 'page' ? 'page settings' : f.kind);
  const out = [`Since ${r.head}: ${r.files.length} file${r.files.length === 1 ? '' : 's'} changed in taste/`];
  for (const f of r.files) {
    const name = f.id || f.file;
    if (f.note) out.push('', `${name}  ${f.status}: ${f.note}`);
    else if (f.status !== 'changed') out.push('', `${name}  ${f.status}  (${what(f)})${f.status === 'added' && f.id ? ': a new screen, read the file.' : ''}`);
    else out.push('', `${name}  changed  (${what(f)})`, ...f.diff.map((l) => '  ' + l));
  }
  const open = listComments(project, { status: 'open' }).filter((c) => !item || c.item === item).length;
  if (open) out.push('', `Also ${open} open comment${open === 1 ? '' : 's'}: read ${open === 1 ? 'it' : 'them'} with taste_comments.`);
  return out.join('\n');
}
