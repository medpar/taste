import fs from 'node:fs';
import path from 'node:path';
import { listComments } from './comments.js';
import { alive, isHere, listSessions, myId } from './sessions.js';
import { mkdirp, now, readJSON, sleep, writeJSON } from './util.js';

/**
 * Handing comments to an agent. The person presses Send on the canvas, which
 * queues the comments here; an agent that runs `taste wait` (or calls
 * taste_wait) takes the queue when it arrives, or at once if something was
 * sent while nobody listened. While it waits, the agent leaves a small file
 * with its process id, which is how the canvas shows that an agent is listening.
 *
 * taste/.cache/agent/handoff.json   {seq, pending: [{seq, at, ids, note, to?}], taken: {seq, at, ids}}
 * taste/.cache/agent/listen-<pid>.json   {pid, since, via}
 *
 * Who that agent is, and what it does with them, is in sessions.js.
 */

const dir = (project) => path.join(project.root, '.cache', 'agent');
const queueFile = (project) => path.join(dir(project), 'handoff.json');

const readQueue = (project) => readJSON(queueFile(project), null) || { seq: 0, pending: [], taken: null };

/** Queues comments for the agent. Without ids, every open comment goes; `to` is the one session they are for (sessions.js). */
export function sendToAgent(project, { ids, note = '', to } = {}) {
  const open = listComments(project, { status: 'open' }).map((c) => c.id);
  // No ids: every open comment. An empty list: none, only the note.
  const list = (ids == null ? open : ids).filter((id) => open.includes(id));
  if (!list.length && !note.trim()) return null;
  const q = readQueue(project);
  q.seq += 1;
  q.pending.push({ seq: q.seq, at: now(), ids: list, note: note.trim(), ...(/^s[\w-]{1,80}$/.test(to || '') ? { to } : {}) });
  mkdirp(dir(project));
  writeJSON(queueFile(project), q);
  return q.pending[q.pending.length - 1];
}

/**
 * Everything sent and not yet taken, as one hand-off; null when there is none.
 * Marks it taken. What was sent to another chat is left for it, unless that
 * chat is gone.
 */
export function takeHandoff(project, me = myId()) {
  const q = readQueue(project);
  const others = q.pending.filter((p) => p.to && p.to !== me && isHere(project, p.to));
  const mine = q.pending.filter((p) => !others.includes(p));
  if (!mine.length) return null;
  const ids = [...new Set(mine.flatMap((p) => p.ids))];
  const notes = mine.map((p) => p.note).filter(Boolean);
  const out = { seq: q.seq, at: mine[0].at, ids, notes };
  q.taken = { seq: q.seq, at: now(), ids };
  q.pending = others;
  writeJSON(queueFile(project), q);
  return out;
}

/** The agents waiting now, the state of the queue, and who listens or works, for the canvas. */
export function agentState(project) {
  const listening = [];
  let names = [];
  try {
    names = fs.readdirSync(dir(project)).filter((n) => /^listen-\d+\.json$/.test(n));
  } catch {}
  for (const n of names) {
    const l = readJSON(path.join(dir(project), n), null);
    if (l && alive(l.pid)) listening.push({ since: l.since, via: l.via });
    else fs.rmSync(path.join(dir(project), n), { force: true });
  }
  const q = readQueue(project);
  const pending = q.pending.length ? { count: new Set(q.pending.flatMap((p) => p.ids)).size, at: q.pending[q.pending.length - 1].at } : null;
  return { listening: listening.length, pending, taken: q.taken, sessions: listSessions(project) };
}

/**
 * Waits for the person to send comments. Resolves with the hand-off, or with
 * null after `timeout` seconds (0 waits for as long as it takes).
 */
export async function waitForHandoff(project, { timeout = 0, via = 'cli', signal } = {}) {
  mkdirp(dir(project));
  const mark = path.join(dir(project), `listen-${process.pid}.json`);
  writeJSON(mark, { pid: process.pid, since: now(), via });
  const end = timeout ? Date.now() + timeout * 1000 : Infinity;
  try {
    for (;;) {
      const h = takeHandoff(project);
      if (h) return h;
      if (Date.now() >= end || signal?.aborted) return null;
      await sleep(600);
      // Something may have cleared the folder; say again that this process is listening.
      if (!fs.existsSync(mark)) writeJSON(mark, { pid: process.pid, since: now(), via });
    }
  } finally {
    fs.rmSync(mark, { force: true });
  }
}
