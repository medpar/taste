import { api, load } from './api.js';
import { attempt, h } from './dom.js';
import { S, describe, item, select, setPage } from './store.js';
import { revealComment } from './canvas/view.js';
import { files, linkMentions } from './compose/show.js';

/** What the comment views share: the canvas thread card, the inbox, the review. */

export const STATUS = { open: 'Open', addressed: 'To review', closed: 'Closed' };
export const WHO = { you: 'You', agent: 'Agent' };

export const patch = (ids, body) => attempt(() => api('PATCH', '/api/comments', { ids, ...body })).then((r) => r && load().catch(() => {}));
export const removeComments = (ids) => attempt(() => api('DELETE', '/api/comments', { ids })).then((r) => r && load().catch(() => {}));

/** A comment's number, shaped and tinted like its pin. */
export const num = (c) => h('span.c-num', { class: `is-${c.status}`, title: STATUS[c.status] }, String(c.n));

export const where = (c) => {
  const it = item(c.item);
  const el = describe(c.anchor);
  return `${it ? it.title : c.item}${el ? ' / ' + el : ''}`;
};

/** “now”, “5 min”, “3 h”, “2 d”, then the date. */
export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Comments in reading order: page by page, screen by screen as they sit on the page, then by number. */
export function ordered(list = S.comments) {
  const rank = new Map();
  S.pages.forEach((p, pi) => p.items.forEach((it, ii) => rank.set(it.id, pi * 10000 + ii)));
  return [...list].sort((a, b) => (rank.get(a.item) ?? 1e9) - (rank.get(b.item) ?? 1e9) || a.n - b.n);
}

/** When the person last asked for this change: their last word before the agent's last reply, or the comment itself. */
export function askedAt(c) {
  const t = c.thread;
  let i = t.length - 1;
  while (i >= 0 && t[i].by !== 'agent') i--;
  for (i--; i >= 0; i--) if (t[i].by !== 'agent') return t[i].at;
  return c.created;
}

/** The latest word on a comment, when it is the agent's. */
export const agentSaid = (c) => {
  const last = c.thread[c.thread.length - 1];
  return last?.by === 'agent' ? last : null;
};

/** Selects a comment and shows the element it is about, on whatever page that is. */
export function focusComment(c) {
  const it = item(c.item);
  if (it && it.page !== S.page) setPage(it.page);
  select(it ? [it.id] : [], { comment: c.id });
  if (it) revealComment(c);
}

const BULLET = /^\s*[-*•]\s+(.*)$/;

/** A line of a message without its bullet, for one-line previews. */
export const unbullet = (line = '') => line.replace(BULLET, '$1');

/** A message's text. Lines that start with "- ", "* " or "•" become a list; everything else stays as written. */
export function prose(text = '') {
  const lines = text.split('\n');
  if (!lines.some((l) => BULLET.test(l))) return text;
  const out = [];
  let list = null;
  let para = [];
  const flush = () => {
    if (para.length) out.push(h('p', {}, para.join('\n')));
    para = [];
  };
  for (const line of lines) {
    const m = BULLET.exec(line);
    if (m) {
      flush();
      if (!list) out.push((list = h('ul.th-list')));
      list.append(h('li', {}, m[1]));
    } else if (list && /^\s+\S/.test(line)) list.lastChild.append(`\n${line.trim()}`);
    else {
      list = null;
      if (line.trim()) para.push(line);
      else flush();
    }
  }
  flush();
  return out;
}

/** The comment and its replies, oldest first. */
export function messages(c) {
  const one = (who, at, text, agent, m) =>
    h('div.th-msg', { class: agent ? 'by-agent' : '' }, h('div.th-who', {}, h('b', {}, who), at ? h('span', { title: new Date(at).toLocaleString() }, ago(at)) : null), text ? linkMentions(h('div.th-text', {}, prose(text)), m.refs) : null, files(m.files));
  return [one(WHO[c.author] || c.author || 'You', c.created, c.body, c.author === 'agent', c), ...c.thread.map((r) => one(WHO[r.by] || r.by, r.at, r.text, r.by === 'agent', r))];
}
