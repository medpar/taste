import fs from 'node:fs';
import path from 'node:path';
import { listComments } from './comments.js';
import { now, readJSON, writeJSON } from './util.js';

/**
 * The agents that work on the project from outside the canvas: a terminal, an
 * editor, a desktop app. Each says who it is and what it is doing in a small
 * file, from the moment it listens or changes something until it is done, so
 * the canvas can show which agent works, where and on what. Tasks started from
 * the canvas are not here: the canvas runs those itself (tasks.js).
 *
 * taste/.cache/agent/session-<key>.json
 *   {id, pid, agent, app, bundle, cwd, via, thread: {id, title}, state: listening|working|done, since, seen,
 *    took: {at, ids, notes}, step, screen, screens}
 */

const QUIET = 3 * 60 * 1000; // no word for this long: it is done, or gone
const LONGEST = 15 * 60 * 1000; // but with comments still open it may be busy in its own files
const BETWEEN = 2 * 60 * 1000; // from the end of one round to listening again
const SCREENS = 12;

const dir = (project) => path.join(project.root, '.cache', 'agent');
const fileOf = (project, key) => path.join(dir(project), `session-${key}.json`);

export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

let self = null;
/**
 * Says which agent this process works for: `{key, pid, agent, app, bundle, cwd, via, thread}`, with `thread` a
 * function, as a chat is renamed while it goes on. A task of the canvas is known already.
 */
export const iAm = (who) => (self = process.env.TASTE_TASK ? null : who);

const mine = (project) => (self ? readJSON(fileOf(project, self.key), null) : null);

function save(project, patch) {
  const { key, thread, ...who } = self;
  // What the canvas shows about an agent is never worth failing its work for.
  try {
    writeJSON(fileOf(project, key), { ...(mine(project) || {}), id: `s${key}`, ...who, thread: thread?.() || null, ...patch, seen: Date.now() });
  } catch {}
}

/** This agent's id among the sessions, or null. */
export const myId = () => (self ? `s${self.key}` : null);

/** Whether an agent is still there to take what was sent to it; one between two waits is. */
export function isHere(project, id) {
  const s = /^s[\w-]+$/.test(id) && readJSON(fileOf(project, id.slice(1)), null);
  if (!s || (s.pid && !alive(s.pid))) return false;
  return Date.now() - s.seen < BETWEEN || listSessions(project).some((x) => x.id === id);
}

/** Whether this agent has work on the canvas under way. */
export const atWork = (project) => mine(project)?.state === 'working';

/** This agent waits for comments. Returns the screens it was on until now. */
export function listens(project) {
  if (!self) return [];
  const was = mine(project);
  save(project, { state: 'listening', pid: process.pid, since: now(), step: null, screen: null, screens: [] });
  return was?.screens || [];
}

/** This agent took what the person sent. */
export function takes(project, { ids, notes }) {
  if (!self) return;
  const on = new Set(listComments(project, { status: 'open' }).filter((c) => ids.includes(c.id)).map((c) => c.item));
  // A command that waited ends now, and the agent it told goes on: only an MCP server stays.
  save(project, { state: 'working', pid: self.pid || null, since: now(), took: { at: now(), ids, notes }, step: null, screen: null, screens: [...on].slice(0, SCREENS) });
}

/** One more thing this agent does: `{text, screen}`. With `begins`, it counts as work even if nothing was sent to it. */
export function steps(project, { text, screen }, { begins = false } = {}) {
  if (!self) return false;
  const was = mine(project);
  const on = was?.state === 'working';
  if (!on && !begins) return false;
  const screens = on ? was.screens || [] : [];
  save(project, {
    state: 'working',
    ...(on ? {} : { since: now(), took: null, screen: null }),
    step: text,
    ...(screen ? { screen } : {}),
    screens: screen && !screens.includes(screen) ? [...screens, screen].slice(-SCREENS) : screens,
  });
  return true;
}

/** This agent is done, or stopped listening. */
export function rests(project) {
  if (mine(project)) save(project, { state: 'done', step: null, screen: null, screens: [] });
}

/** The process ends: nothing of it stays. */
export function leaves(project) {
  if (self) fs.rmSync(fileOf(project, self.key), { force: true });
}

/** The agents that listen or work now, oldest first. Files of those that are gone are removed. */
export function listSessions(project) {
  let names = [];
  try {
    names = fs.readdirSync(dir(project)).filter((n) => /^session-[\w-]+\.json$/.test(n));
  } catch {}
  let open = null;
  const out = [];
  for (const n of names) {
    const file = path.join(dir(project), n);
    let s = null;
    try {
      s = readJSON(file, null);
    } catch {}
    const quiet = Date.now() - (s?.seen || 0);
    if (!s || (s.pid ? !alive(s.pid) : quiet > LONGEST)) {
      fs.rmSync(file, { force: true });
      continue;
    }
    if (s.state === 'working' && quiet > QUIET) {
      open ||= new Set(listComments(project, { status: 'open' }).map((c) => c.id));
      if (quiet > LONGEST || !s.took?.ids.some((id) => open.has(id))) continue;
    } else if (s.state !== 'working' && s.state !== 'listening') continue;
    const { pid, seen, ...rest } = s;
    out.push(rest);
  }
  return out.sort((a, b) => (a.since < b.since ? -1 : 1));
}

/**
 * What people with a link may know: which agent works, on which screens and
 * on how many comments. Not its chat, its folder, its app, what it was told or its steps.
 * `tasks` are the ones the canvas runs, as `{id, agent, started, targets, screen, comments}`.
 */
export function forOthers(state, tasks = []) {
  const { sessions = [], ...rest } = state;
  return {
    ...rest,
    sessions: [
      ...sessions.filter((s) => s.state === 'working').map(({ id, agent, state: st, since, screen, screens, took }) => ({ id, agent, state: st, since, screen, screens, took: took && { at: took.at, ids: took.ids } })),
      ...tasks.map((t) => ({ id: t.id, agent: t.agent, state: 'working', since: t.started, screen: t.screen || null, screens: t.targets.map((x) => x.id).slice(0, SCREENS), took: t.comments ? { at: t.started, ids: t.comments } : null })),
    ],
  };
}
