import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { launchOf } from '../src/agents/run.js';
import { stepOf } from '../src/agents/steps.js';
import { listRecipes, removeRecipe, saveRecipe } from '../src/core/recipes.js';
import { taskPrompt } from '../src/core/tasks.js';
import { startServer } from '../src/server/index.js';
import { tempProject } from './helpers.js';

/** A stand-in for Claude Code: it prints the same JSON, and does what the request says in capitals. */
const FAKE = `#!${process.execPath}
import fs from 'node:fs';
let input = '';
for await (const d of process.stdin) input += d;
const say = (o) => console.log(JSON.stringify(o));
say({ type: 'system', subtype: 'init', session_id: 's-' + process.pid });
const file = (/taste\\/pages\\/(\\S+\\.html)/.exec(input) || [])[1];
fs.appendFileSync('runs.log', process.argv.slice(2).join(' ') + '\\n');
say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__taste__taste_update_styles', input: { item: file } }] } });
if (input.includes('SLOW')) await new Promise((r) => setTimeout(r, 700));
if (input.includes('FOREVER')) await new Promise((r) => setTimeout(r, 60000));
if (input.includes('FAIL')) { say({ type: 'result', subtype: 'error', is_error: true, result: 'Out of credit' }); process.exit(1); }
if (input.includes('EDIT')) fs.appendFileSync('taste/pages/' + file, '<p>From the agent</p>\\n');
if (input.includes('ADD')) fs.writeFileSync('taste/pages/app/new.html', '<h1>New</h1>\\n');
say({ type: 'result', subtype: 'success', result: '- Done', session_id: 's-1' });
`;

/** Puts the stand-in first on the PATH, so these tests need no agent on the computer. */
function fakeClaude(t) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-bin-'));
  fs.writeFileSync(path.join(bin, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(bin, 'claude'), FAKE, { mode: 0o755 });
  const was = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${was}`;
  t.after(() => {
    process.env.PATH = was;
    fs.rmSync(bin, { recursive: true, force: true });
  });
}

async function canvas(t) {
  fakeClaude(t);
  const project = tempProject(t);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true, runner: true });
  t.after(() => ctx.close());
  const api = async (method, route, body) => {
    const r = await fetch(ctx.url + route, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  };
  const ended = async (id) => {
    for (let i = 0; i < 400; i++) {
      const { task } = await api('GET', `/api/tasks?id=${id}`);
      if (task.ended) return task;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`${id} did not end`);
  };
  const file = (id) => path.join(project.root, 'pages', id);
  return { project, ctx, api, ended, file };
}

const home = { id: 'app/home.html' };

test('an agent started from the canvas edits a screen, and its change can be undone and redone', async (t) => {
  const { api, ended, file, project } = await canvas(t);
  const was = fs.readFileSync(file(home.id), 'utf8');
  const { tasks } = await api('POST', '/api/tasks', { prompt: 'EDIT and ADD', targets: [home], agent: 'claude' });
  const task = await ended(tasks[0].id);
  assert.equal(task.status, 'done');
  assert.equal(task.reply, '- Done');
  assert.match(task.steps[0].text, /^Restyling /);
  assert.deepEqual(task.changed.map((c) => [c.path, c.how]).sort(), [['pages/app/home.html', 'changed'], ['pages/app/new.html', 'added']]);
  assert.match(fs.readFileSync(file(home.id), 'utf8'), /From the agent/);
  // By default it may write to taste/ only, and never asks or waits for the person.
  const flags = fs.readFileSync(path.join(project.repo, 'runs.log'), 'utf8');
  assert.match(flags, /--permission-mode default/);
  assert.match(flags, /Edit\(\/\/.+\/taste\/\*\*\)/);

  await api('POST', '/api/tasks/undo', { id: task.id });
  assert.equal(fs.readFileSync(file(home.id), 'utf8'), was);
  assert.equal(fs.existsSync(file('app/new.html')), false);
  await assert.rejects(api('POST', '/api/tasks/undo', { id: task.id }), /undone already/);
  await api('POST', '/api/tasks/undo', { id: task.id, redo: true });
  assert.match(fs.readFileSync(file(home.id), 'utf8'), /From the agent/);
  assert.equal(fs.existsSync(file('app/new.html')), true);
});

test('two tasks on one screen take turns; failures say why; stop ends the process', async (t) => {
  const { api, ended, ctx } = await canvas(t);
  const ask = async (prompt, more = {}) => (await api('POST', '/api/tasks', { prompt, targets: [home], ...more })).tasks[0];
  const a = await ask('SLOW EDIT');
  const b = await ask('FAIL');
  assert.equal(a.status, 'running');
  assert.equal(b.status, 'queued');
  assert.equal((await ended(a.id)).status, 'done');
  const failed = await ended(b.id);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error, 'Out of credit');

  await assert.rejects(api('POST', '/api/agents/open', { id: 'nobody' }), /does not know which app/);

  const c = await ask('FOREVER');
  assert.deepEqual((await api('GET', '/api/state')).working, [home.id]);
  await api('POST', '/api/tasks/stop', { id: c.id });
  assert.equal((await ended(c.id)).status, 'stopped');
  assert.equal(ctx.runner.busy, false);
  assert.deepEqual((await api('GET', '/api/state')).working, []);

  // A reply goes on in the same conversation.
  const again = (await api('POST', '/api/tasks/reply', { id: a.id, prompt: 'EDIT once more' })).task;
  assert.equal(again.parent, a.id);
  assert.equal((await ended(again.id)).status, 'done');
});

test('several directions each get their own copy of the screen, at the same time', async (t) => {
  const { api, ended, file } = await canvas(t);
  const was = fs.readFileSync(file(home.id), 'utf8');
  const { tasks } = await api('POST', '/api/tasks', { prompt: 'SLOW EDIT', targets: [home], directions: 2 });
  assert.deepEqual(tasks.map((x) => x.status), ['running', 'running']);
  assert.equal(new Set(tasks.map((x) => x.targets[0].id)).size, 2);
  const done = await Promise.all(tasks.map((x) => ended(x.id)));
  // Each one keeps only its own change, though both ran together.
  assert.deepEqual(done.map((x) => x.changed.map((c) => c.screen)), tasks.map((x) => [x.targets[0].id]));
  assert.equal(fs.readFileSync(file(home.id), 'utf8'), was);
});

test('the prompt says what was asked, where, and what the agent may touch', (t) => {
  const project = tempProject(t);
  const task = { prompt: 'Make it calmer', targets: [{ id: 'app/home.html', title: 'Home', anchor: { tag: 'h1', text: 'Welcome', line: 3 } }], page: 'app', scope: 'designs' };
  const text = taskPrompt(project, task);
  assert.match(text, /Make it calmer/);
  assert.match(text, /<h1> "Welcome" at taste\/pages\/app\/home\.html:3/);
  assert.match(text, /Change files in taste\/ only/);
  assert.match(taskPrompt(project, { ...task, scope: 'code' }), /may change the app's code/);
});

test('reads what Codex prints, and names the step for the canvas', async (t) => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-bin-'));
  t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bin, 'codex'), '', { mode: 0o755 });
  const was = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => (process.env.PATH = was));
  const project = tempProject(t);
  const { read, cwd, args } = launchOf(project, { id: 't1', agent: 'codex', scope: 'designs' });
  assert.equal(cwd, project.root); // its sandbox writes inside its folder only
  assert.equal(args.at(-1), '-');
  assert.deepEqual(read({ type: 'thread.started', thread_id: 'x' }), { session: 'x' });
  assert.equal(read({ type: 'item.completed', item: { type: 'agent_message', text: 'Hi' } }).reply, 'Hi');
  const [step] = read({ type: 'item.started', item: { type: 'mcp_tool_call', server: 'taste', tool: 'taste_tree', arguments: { items: ['home'] } } }).steps;
  assert.deepEqual(stepOf([{ id: 'app/home.html', file: 'home.html', title: 'Home' }], step), { text: 'Reading Home', screen: 'app/home.html' });
});

test('a project keeps its own recipes, and they win over the built-in ones', (t) => {
  const project = tempProject(t);
  const built = listRecipes(project).length;
  const r = saveRecipe(project, { title: 'Match the brand', prompt: 'Compare it with the brand page.', on: 'screen' });
  assert.deepEqual(r, { id: 'match-the-brand', title: 'Match the brand', on: 'screen', prompt: 'Compare it with the brand page.', own: true });
  assert.equal(listRecipes(project).length, built + 1);
  saveRecipe(project, { title: 'Polish', prompt: 'Our way.' });
  assert.equal(listRecipes(project).find((x) => x.id === 'polish').prompt, 'Our way.');
  removeRecipe(project, 'polish');
  assert.notEqual(listRecipes(project).find((x) => x.id === 'polish').prompt, 'Our way.');
});

test('Claude Code may write to the taste folder wherever it moves to, and nowhere else', (t) => {
  fakeClaude(t);
  const project = tempProject(t);
  const { args } = launchOf(project, { id: 't1', agent: 'claude', scope: 'designs', targets: [] });
  const rules = args.filter((a) => /^(?:Edit|Write)\(/.test(a));
  assert.ok(rules.length >= 2);
  for (const r of rules) assert.match(r, /^(?:Edit|Write)\(\/\/.+\/taste\/\*\*\)$/);
  assert.ok(!args.includes('acceptEdits'));
});
