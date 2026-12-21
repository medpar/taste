import fs from 'node:fs';
import path from 'node:path';
import { FILES_DIR, cleanFiles, cleanRefs, fileLines, refLines, removeAttachments } from './attachments.js';
import { itemPath, kindOf } from './project.js';
import { TasteError, exists, mkdirp, now, readJSON, writeJSON } from './util.js';

/**
 * A comment is one small JSON file in taste/comments. Its life:
 *   open       the person wrote it and it waits for an agent
 *   addressed  an agent made the change and left a note; it waits for review
 *   closed     the person accepted it
 */
export const STATUSES = ['open', 'addressed', 'closed'];

const dir = (project) => path.join(project.root, 'comments');
const file = (project, id) => path.join(dir(project), `${id}.json`);

const commentCache = new Map(); // abs -> {mtimeMs, size, value}
const cloneComment = (c) => ({ ...c, anchor: c.anchor ? { ...c.anchor } : {}, thread: Array.isArray(c.thread) ? c.thread.map((r) => ({ ...r })) : [] });

/** Files and mentions go on a comment or a reply only when there are some. */
const extras = (files, refs) => {
  const f = cleanFiles(files);
  const r = cleanRefs(refs);
  return { ...(f.length ? { files: f } : {}), ...(r.length ? { refs: r } : {}) };
};

function readCommentRaw(abs) {
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    commentCache.delete(abs);
    return null;
  }
  if (!st.isFile()) return null;
  const hit = commentCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value;
  const value = readJSON(abs, false);
  if (!value) {
    commentCache.delete(abs);
    return null;
  }
  if (commentCache.size >= 4000) commentCache.delete(commentCache.keys().next().value);
  commentCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value });
  return value;
}

export function listComments(project, { status, page, item } = {}) {
  const d = dir(project);
  let files;
  try {
    files = fs.readdirSync(d);
  } catch {
    return [];
  }
  const checkStatus = status && status !== 'all';
  const pagePrefix = page ? page + '/' : '';
  const out = [];
  for (const f of files) {
    if (!/^c\d+\.json$/.test(f)) continue;
    const c = readCommentRaw(path.join(d, f));
    if (!c) continue;
    if (checkStatus && c.status !== status) continue;
    if (pagePrefix && !c.item?.startsWith(pagePrefix)) continue;
    if (item && c.item !== item) continue;
    out.push(cloneComment(c));
  }
  return out.sort((a, b) => a.n - b.n);
}

export function getComment(project, id) {
  const c = readJSON(file(project, normalizeId(id)), false);
  if (!c) throw new TasteError(`No comment ${id}. Run \`taste comments --status all\` to list them.`);
  return c;
}

const normalizeId = (id) => {
  const m = /^#?c?(\d+)$/i.exec(String(id).trim());
  if (!m) throw new TasteError(`Not a comment id: ${id}`);
  return `c${+m[1]}`;
};

export function createComment(project, { item, anchor = {}, body = '', author = 'you', files, refs }) {
  const more = extras(files, refs);
  if (!body?.trim() && !more.files) throw new TasteError('A comment needs some text.');
  const d = dir(project);
  mkdirp(d);
  let max = 0;
  for (const f of fs.readdirSync(d)) {
    const m = /^c(\d+)\.json$/.exec(f);
    if (m) {
      const num = +m[1];
      if (num > max) max = num;
    }
  }
  const n = max + 1;
  const c = { id: `c${n}`, n, status: 'open', item, anchor, body: (body || '').trim(), ...more, author, created: now(), updated: now(), thread: [] };
  writeJSON(file(project, c.id), c);
  return c;
}

function save(project, c) {
  c.updated = now();
  writeJSON(file(project, c.id), c);
  return c;
}

/** Adds a reply. `status` moves the comment at the same time, which is how an agent marks it addressed. */
export function replyComment(project, id, { by = 'agent', text = '', status, files, refs } = {}) {
  const c = getComment(project, id);
  if (status && !STATUSES.includes(status)) throw new TasteError(`Unknown status "${status}". Use one of: ${STATUSES.join(', ')}.`);
  const more = extras(files, refs);
  if (text.trim() || more.files) c.thread.push({ by, at: now(), text: text.trim(), ...more });
  if (status) c.status = status;
  return save(project, c);
}

export function updateComment(project, id, patch) {
  const c = getComment(project, id);
  if (patch.status) {
    if (!STATUSES.includes(patch.status)) throw new TasteError(`Unknown status "${patch.status}".`);
    c.status = patch.status;
  }
  if (typeof patch.body === 'string' && (patch.body.trim() || c.files?.length) && patch.body.trim() !== c.body) {
    c.body = patch.body.trim();
    c.edited = now();
    retag(c, patch.refs);
  }
  if (patch.anchor) c.anchor = { ...c.anchor, ...patch.anchor };
  return save(project, c);
}

/** After an edit, the mentions still written in the text, with any new ones. */
function retag(m, refs) {
  const text = m.body ?? m.text;
  const all = [...(m.refs || []), ...cleanRefs(refs)];
  const kept = all.filter((r, i) => text.includes(`@${r.label}`) && all.findIndex((x) => x.label === r.label) === i);
  if (kept.length) m.refs = kept;
  else delete m.refs;
}

/** Rewrites one reply, found by when it was written. Its files stay. */
export function editReply(project, id, at, { text = '', refs } = {}) {
  const c = getComment(project, id);
  const r = c.thread.find((x) => x.at === at);
  if (!r) throw new TasteError(`No reply from ${at} on ${c.id}.`);
  if (!text.trim() && !r.files?.length) throw new TasteError('A reply needs some text.');
  if (text.trim() === r.text) return c;
  r.text = text.trim();
  r.edited = now();
  retag(r, refs);
  return save(project, c);
}

export function deleteComment(project, id) {
  const abs = file(project, normalizeId(id));
  const c = readJSON(abs, false);
  if (c) removeAttachments(project, c);
  commentCache.delete(abs);
  fs.rmSync(abs, { force: true });
}

/** Removes files pasted into a comment box that was never sent, once they are a day old. */
export function sweepFiles(project, maxAge = 86400000) {
  const d = path.join(project.root, FILES_DIR);
  let names;
  try {
    names = fs.readdirSync(d);
  } catch {
    return 0;
  }
  const used = new Set();
  for (const c of listComments(project)) for (const f of [...(c.files || []), ...c.thread.flatMap((r) => r.files || [])]) used.add(f.path.split('/').pop());
  let n = 0;
  for (const name of names) {
    if (used.has(name) || name.startsWith('.')) continue;
    try {
      if (Date.now() - fs.statSync(path.join(d, name)).mtimeMs < maxAge) continue;
      fs.rmSync(path.join(d, name), { force: true });
      n++;
    } catch {}
  }
  return n;
}

export const counts = (comments) => {
  const out = { open: 0, addressed: 0, closed: 0 };
  for (const c of comments) out[c.status] = (out[c.status] || 0) + 1;
  return out;
};

/**
 * The line of the commented element in its screen file today. The line stored
 * with the comment goes stale as the file is edited, so look for the anchor's
 * text near it.
 */
function currentLine(project, c, lineCache) {
  const a = c.anchor || {};
  if (!a.line || !['html', 'jsx'].includes(kindOf(c.item.split('/').pop()))) return a.line;
  const needle = (a.text || '').slice(0, 32).trim();
  if (needle.length < 4) return a.line;
  let lines = lineCache?.get(c.item);
  if (lines === undefined) {
    try {
      lines = fs.readFileSync(itemPath(project, c.item), 'utf8').split('\n');
    } catch {
      lines = null;
    }
    lineCache?.set(c.item, lines);
  }
  if (!lines) return a.line;
  let best = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(needle) && (best === null || Math.abs(i + 1 - a.line) < Math.abs(best - a.line))) best = i + 1;
  }
  return best ?? a.line;
}

/** How an anchor reads in one line: `<button.p-btn> "New evaluation" in Button`. */
export function describeAnchor(a = {}) {
  if (!a.tag) return a.point ? `at ${Math.round(a.point[0])},${Math.round(a.point[1])}` : '';
  const cls = (a.classes || '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
  let s = `<${a.tag}${a.id ? '#' + a.id : ''}${cls ? '.' + cls : ''}>`;
  if (a.text) s += ` "${a.text.length > 48 ? a.text.slice(0, 48) + '…' : a.text}"`;
  if (a.layer) s += ` layer "${a.layer}"`;
  if (a.component) s += ` in ${a.component}`;
  return s;
}

/**
 * How an agent words a reply. The person reads it in a small card on the
 * canvas, between other things, so it is a few short lines, not a report.
 */
export const REPLY_STYLE = 'Reply in 1 to 3 short bullets ("- " lines), a few plain words each, about what the person will see. No preamble, no recap of the comment, no file or token names unless asked.';

/** A nudge when a reply is longer than REPLY_STYLE asks, or '' when it is short. */
export function replyHint(text = '') {
  const t = text.trim();
  const words = t ? t.split(/\s+/).length : 0;
  const lines = t.split('\n').filter((l) => l.trim());
  if (words <= 40 && lines.length <= 4 && lines.every((l) => l.length <= 100)) return '';
  return ` That reply is long (${words} words). Keep the next ones to 1 to 3 short bullets, a few words each.`;
}

/** The compact text an agent reads. One block per comment, nothing it does not need. */
export function digest(project, comments, { all = [] } = {}) {
  const k = counts(all.length ? all : comments);
  const lines = [`${k.open} open, ${k.addressed} addressed (waiting for review), ${k.closed} closed`];
  const lineCache = new Map();
  for (const c of comments) {
    const line = currentLine(project, c, lineCache);
    const where = `taste/pages/${c.item}${line ? ':' + line : ''}`;
    lines.push('', `${c.id} [${c.status}] ${where}  ${describeAnchor(c.anchor)}`.trimEnd());
    if (c.body) lines.push(...c.body.split('\n').map((l) => '  ' + l));
    lines.push(...fileLines(c.files), ...refLines(c.refs, describeAnchor));
    if (c.anchor?.selector && !c.anchor.line) lines.push(`  selector: ${c.anchor.selector}`);
    for (const r of c.thread) {
      lines.push(`  > ${r.by}: ${r.text.replace(/\n/g, '\n    ')}`.trimEnd());
      lines.push(...fileLines(r.files, '    '), ...refLines(r.refs, describeAnchor, '    '));
    }
  }
  if (comments.some((c) => c.files || c.thread.some((r) => r.files))) lines.push('', 'Files are what the person attached: open each one before you change anything. An @ names a screen, element or token they mean.');
  if (comments.length) lines.push('', 'After a change: taste address <id> "- what changed", 1 to 3 short bullets. Only the person closes a comment.');
  return lines.join('\n');
}
