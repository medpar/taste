import fs from 'node:fs';
import path from 'node:path';
import { cleanFiles, cleanRefs, fileLines, imageFiles, refLines } from './attachments.js';
import { readBrief } from './briefs.js';
import { REPLY_STYLE, describeAnchor, digest, listComments } from './comments.js';
import { kindOf, resolveItem, splitId } from './project.js';
import { keepVersion } from './versions.js';
import { TasteError, isInside, now, readJSON, sha1, writeFile, writeJSON } from './util.js';

/**
 * Tasks: work handed to a coding agent from the canvas. The canvas runs the
 * agent itself (server/runner.js), so a request starts at once and nobody has
 * to be listening in a terminal. One small file per task, local to this
 * computer, never committed:
 *
 * taste/.cache/agent/tasks/t<n>.json
 *   {id, at, prompt, targets: [{id, title, anchor?}], page, comments, files, refs, agent, model, scope,
 *    status: queued|running|done|failed|stopped, started, ended, session, steps, reply, error, changed, undone, group}
 * taste/.cache/agent/tasks/t<n>/before/…  the files it changed, as they were
 * taste/.cache/agent/tasks/t<n>/after/…   as it left them, kept by an undo
 */

const KEEP = 60;
const dir = (project) => path.join(project.root, '.cache', 'agent', 'tasks');
const fileOf = (project, id) => path.join(dir(project), `${id}.json`);
const isId = (id) => /^t\d+$/.test(id || '');

export function listTasks(project) {
  let names = [];
  try {
    names = fs.readdirSync(dir(project)).filter((n) => /^t\d+\.json$/.test(n));
  } catch {}
  return names
    .map((n) => {
      try {
        return readJSON(path.join(dir(project), n), null);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => +a.id.slice(1) - +b.id.slice(1));
}

export const saveTask = (project, task) => writeJSON(fileOf(project, task.id), task);

export function removeTask(project, id) {
  if (!isId(id)) throw new TasteError(`No task "${id}".`);
  fs.rmSync(fileOf(project, id), { force: true });
  fs.rmSync(path.join(dir(project), id), { recursive: true, force: true });
}

/** Older tasks make room; one that has not ended never goes. */
export function sweepTasks(project, tasks) {
  const ended = tasks.filter((t) => t.ended);
  const old = ended.slice(0, Math.max(0, ended.length - KEEP));
  for (const t of old) removeTask(project, t.id);
  return tasks.filter((t) => !old.includes(t));
}

const anchorOf = (a) => (a && typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : null);

/** A task from what the canvas or the CLI sent, checked against the project. Not saved yet. */
export function newTask(project, tasks, b) {
  const prompt = String(b.prompt || '').trim();
  const open = b.comments?.length ? listComments(project, { status: 'open' }).filter((c) => b.comments.includes(c.id)) : [];
  if (!prompt && !open.length) throw new TasteError('Say what the agent should do.');
  const seen = new Set();
  const targets = [];
  const add = (id, anchor) => {
    const it = resolveItem(project, id);
    if (!anchor && seen.has(it.id)) return;
    seen.add(it.id);
    targets.push({ id: it.id, title: it.title, ...(anchor ? { anchor: anchorOf(anchor) } : {}) });
  };
  for (const t of b.targets || []) add(t.id || t, t.anchor);
  for (const c of open) add(c.item);
  const n = Math.max(0, ...tasks.map((t) => +t.id.slice(1))) + 1;
  return {
    id: `t${n}`,
    at: now(),
    prompt,
    targets,
    page: b.page || (targets[0] ? splitId(targets[0].id).page : null),
    ...(open.length ? { comments: open.map((c) => c.id) } : {}),
    ...(b.files?.length ? { files: cleanFiles(b.files) } : {}),
    ...(b.refs?.length ? { refs: cleanRefs(b.refs) } : {}),
    agent: b.agent,
    model: String(b.model || '').replace(/[^\w.:[\]-]/g, '') || null,
    scope: b.scope === 'code' ? 'code' : 'designs',
    ...(b.group ? { group: b.group } : {}),
    ...(b.parent ? { parent: b.parent } : {}),
    status: 'queued',
    steps: [],
  };
}

/** Open comments by the screen they are on, so each screen can go to its own agent: `[{targets, comments}]`. */
export function byScreen(project, ids) {
  const map = new Map();
  for (const c of listComments(project, { status: 'open' })) if (ids.includes(c.id)) map.set(c.item, [...(map.get(c.item) || []), c.id]);
  return [...map].map(([id, comments]) => ({ targets: [{ id }], comments }));
}

function where(project, task) {
  if (!task.targets.length) return task.page ? [`The page they are on: taste/pages/${task.page}/`] : [];
  return task.targets.map((t) => {
    const at = t.anchor?.line ? `:${t.anchor.line}` : '';
    return t.anchor?.tag ? `- In "${t.title}", the element ${describeAnchor(t.anchor)} at taste/pages/${t.id}${at}` : `- "${t.title}", taste/pages/${t.id}`;
  });
}

/** What the agent is told: the request, what it is about, and how work started from the canvas goes. */
export function taskPrompt(project, task) {
  const lines = [`You were started from the ${project.name} design canvas (Taste) by the person looking at it. They watch the canvas while you work, and read your last message when you are done.`];
  if (task.prompt) lines.push('', 'What they ask:', task.prompt);
  const w = where(project, task);
  if (w.length) lines.push('', task.targets.length ? 'About:' : 'Where:', ...w);
  if (task.files?.length || task.refs?.length) lines.push('', 'With it (open each file before you change anything):', ...fileLines(task.files), ...refLines(task.refs, describeAnchor));
  if (task.comments?.length) {
    const all = listComments(project, { status: 'all' });
    lines.push('', 'Comments to address:', digest(project, all.filter((c) => task.comments.includes(c.id)), { all }).replace(/\n\nAfter a change:[^\n]*$/, ''));
  }
  const brief = task.page && readBrief(project, task.page);
  if (brief) lines.push('', `Brief of the ${task.page} page:`, ...brief.split('\n').map((l) => `  ${l}`));
  if (task.direction) {
    const { n, of, label } = task.direction;
    if (label) lines.push('', `Your direction is “${label}”. This screen is one of ${of} copies that try different directions${of > 1 ? '; other agents work on the rest right now' : ''}. Change only this screen, and commit to the direction.`);
    else lines.push('', `This screen is direction ${n} of ${of}. Other agents try the same request on the other copies right now, so ${n === 1 ? 'take the most direct reading of it' : 'take a route clearly different from the most obvious one'}. Change only this screen, and set label="…" in its first-line comment to two or three words that name your direction.`);
  }
  lines.push(
    '',
    'How to work:',
    '- The taste_* tools read, edit and photograph screens; editing the files directly is fine too. For more than a small change, read taste/AGENTS.md first.',
    task.scope === 'code' ? '- You may change the app\'s code as well as the designs.' : '- Change files in taste/ only. If the request needs the app\'s code, say so at the end instead.',
    '- Change what was asked and leave the rest as it is. Use the project tokens and components.',
    '- Look at each screen you changed with taste_screenshot before you finish, and fix what looks wrong.',
    '- If you add, remove or move screens, call taste_tidy on the page at the end, so no gaps or stray screens are left on the canvas.',
    task.comments?.length ? '- Mark each comment you dealt with using taste_comment_update (action "address"). Never close one.' : null,
    '- Nobody can answer questions while you work: choose the sensible reading and say which one you took.',
    '- Do not call taste_wait, start other agents, or commit anything.',
    `- End with one message to the person. ${REPLY_STYLE}`,
  );
  return lines.filter((l) => l !== null).join('\n');
}

/** Images that go with a task, for agents that take them as files. */
export const taskImages = (project, task) => imageFiles(project, [{ files: task.files || [] }, ...listComments(project, { status: 'all' }).filter((c) => task.comments?.includes(c.id))]);

const WATCHED = ['pages', 'tokens', 'styles', 'kit'];
const TEXT = /\.(?:html|jsx|tsx|ts|js|css|json|md)$/i;

/** Every design file as it is now: path in taste/ → text. What a task changed is read against it. */
export function snapshot(project) {
  const out = new Map();
  const walk = (rel) => {
    let list = [];
    try {
      list = fs.readdirSync(path.join(project.root, rel), { withFileTypes: true });
    } catch {}
    for (const f of list) {
      const r = `${rel}/${f.name}`;
      if (f.name.startsWith('.') || f.name.includes('.tmp-') || f.name === 'layout.json' || f.name === 'page.json') continue;
      if (f.isDirectory()) walk(r);
      else if (TEXT.test(f.name)) {
        try {
          out.set(r, fs.readFileSync(path.join(project.root, r), 'utf8'));
        } catch {}
      }
    }
  };
  WATCHED.forEach(walk);
  return out;
}

const screenOf = (rel) => (/^pages\/[^/]+\/[^/]+$/.test(rel) && ['html', 'jsx'].includes(kindOf(path.basename(rel))) ? rel.slice(6) : null);

/**
 * What changed since `before`, kept with the task so it can be compared and
 * undone: `[{path, how: 'changed'|'added'|'removed', screen?, version?, sha?}]`.
 * `mine(path)` leaves out files another task is working on.
 */
export function keepChanges(project, task, before, mine = () => true) {
  const after = snapshot(project);
  const changed = [];
  for (const rel of new Set([...before.keys(), ...after.keys()])) {
    const [was, is] = [before.get(rel), after.get(rel)];
    if (was === is || !mine(rel)) continue;
    const screen = screenOf(rel);
    if (was !== undefined) writeFile(path.join(dir(project), task.id, 'before', rel), was);
    changed.push({
      path: rel,
      how: was === undefined ? 'added' : is === undefined ? 'removed' : 'changed',
      ...(screen ? { screen } : {}),
      ...(screen && was !== undefined && is !== undefined ? { version: keepVersion(project, screen, was) } : {}),
      ...(is !== undefined ? { sha: sha1(is) } : {}),
    });
  }
  return changed;
}

/** Puts the files a task changed back as they were, or with `redo`, as the task left them. Returns the paths written. */
export function undoTask(project, task, { redo = false } = {}) {
  if (!task.changed?.length) throw new TasteError('This task changed nothing in the designs.');
  if (!!task.undone !== redo) throw new TasteError(redo ? 'This task was not undone.' : 'This task was undone already.');
  const base = path.join(dir(project), task.id);
  const [from, to] = redo ? ['after', 'before-redo'] : ['before', 'after'];
  const paths = [];
  for (const c of task.changed) {
    const abs = path.join(project.root, c.path);
    if (!isInside(project.root, abs)) continue;
    const read = (f) => {
      try {
        return fs.readFileSync(f, 'utf8');
      } catch {
        return null;
      }
    };
    const is = read(abs);
    // What is there now is kept first: a screen edited by hand since then is still in its history.
    if (is !== null) {
      writeFile(path.join(base, to, c.path), is);
      if (c.screen) keepVersion(project, c.screen, is);
    }
    const text = read(path.join(base, from, c.path));
    if (text !== null) writeFile(abs, text);
    else fs.rmSync(abs, { force: true });
    paths.push(abs);
  }
  return paths;
}
