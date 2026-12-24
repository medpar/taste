import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { appOf, nameOf, shellAgent } from '../src/agents/who.js';
import { createComment } from '../src/core/comments.js';
import { agentState, sendToAgent } from '../src/core/handoff.js';
import { forOthers, listSessions } from '../src/core/sessions.js';
import { tempProject } from './helpers.js';

const TASTE = fileURLToPath(new URL('../bin/taste.js', import.meta.url));

/** An agent connected through the MCP, as Claude Code connects. */
function agent(t, project, env = {}) {
  const child = spawn(process.execPath, [TASTE, 'mcp', '--project', project.repo], { env: { ...process.env, TASTE_TASK: '', TASTE_HOME: path.join(project.repo, 'home'), TERM_PROGRAM: 'ghostty', __CFBundleIdentifier: '', ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  const waiting = new Map();
  let rest = '';
  child.stdout.on('data', (d) => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      const m = JSON.parse(l);
      waiting.get(m.id)?.(m.result);
    }
  });
  let n = 0;
  const ask = (method, params) =>
    new Promise((resolve) => {
      waiting.set(++n, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
    });
  return { child, start: () => ask('initialize', { clientInfo: { name: 'claude-code', version: '2' } }), call: (name, args = {}) => ask('tools/call', { name, arguments: args }) };
}

const until = async (fn) => {
  for (let i = 0; i < 200; i++) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('It did not happen');
};

test('an agent in a terminal shows who it is, what it took and where it works, until it listens again', async (t) => {
  const project = tempProject(t);
  const c = createComment(project, { item: 'app/home.html', body: 'Quieter button' });
  const a = agent(t, project);
  await a.start();
  await a.call('taste_status');
  assert.deepEqual(listSessions(project), [], 'looking around is not work');

  const wait = a.call('taste_wait', { timeout: 10 });
  const [ear] = await until(() => listSessions(project).length && listSessions(project));
  assert.equal(ear.state, 'listening');
  assert.equal(ear.agent, 'Claude Code');
  assert.equal(ear.app, 'Ghostty');
  sendToAgent(project, { ids: [c.id], note: 'Try it' });
  await wait;
  const [took] = listSessions(project);
  assert.equal(took.state, 'working');
  assert.deepEqual([took.took.ids, took.took.notes, took.screens, took.screen], [[c.id], ['Try it'], ['app/home.html'], null]);

  await a.call('taste_tree', { items: ['home'] });
  assert.deepEqual(listSessions(project).map((s) => [s.step, s.screen]), [['Reading Home', 'app/home.html']]);
  await a.call('taste_comment_update', { ids: [c.id], action: 'address', text: '- Quieter' });
  assert.equal(listSessions(project)[0].step, 'Answering comments');

  const again = a.call('taste_wait', { timeout: 10 });
  await until(() => listSessions(project)[0]?.state === 'listening');
  assert.deepEqual(listSessions(project)[0].screens, []);
  sendToAgent(project, { note: 'Thanks' });
  await again;
  await a.call('taste_finish');
  assert.deepEqual(listSessions(project), []);

  a.child.stdin.end();
  await new Promise((r) => a.child.once('exit', r));
  assert.deepEqual(fs.readdirSync(path.join(project.root, '.cache', 'agent')).filter((n) => n.startsWith('session-')), []);
});

test('an agent the canvas started is its task, not one more agent', async (t) => {
  const project = tempProject(t);
  const a = agent(t, project, { TASTE_TASK: 't1' });
  await a.start();
  await a.call('taste_create_screen', { page: 'app', name: 'New' });
  assert.deepEqual(listSessions(project), []);
});

test('agents that died or went quiet are not shown; one with comments still open gets longer', (t) => {
  const project = tempProject(t);
  const c = createComment(project, { item: 'app/home.html', body: 'Quieter button' });
  const put = (key, s) => {
    const file = path.join(project.root, '.cache', 'agent', `session-${key}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ id: `s${key}`, pid: process.pid, agent: 'Codex', state: 'working', since: new Date().toISOString(), seen: Date.now(), took: null, screens: [], ...s }));
    return file;
  };
  const dead = put('1', { pid: 2 ** 30 });
  put('2', { seen: Date.now() - 5 * 60000 });
  put('3', { seen: Date.now() - 5 * 60000, took: { at: 'x', ids: [c.id], notes: [] } });
  put('4', {});
  assert.deepEqual(listSessions(project).map((s) => s.id).sort(), ['s3', 's4']);
  assert.equal(fs.existsSync(dead), false);
});

test('people with a link see who works and where, not what was said or from which folder', (t) => {
  const project = tempProject(t);
  const mine = { id: 's1', agent: 'Codex', app: 'iTerm', cwd: '~/secret', via: 'mcp', state: 'working', since: 'x', took: { at: 'y', ids: ['c1'], notes: ['private'] }, step: 'Running rm', screen: 'app/home.html', screens: ['app/home.html'] };
  const task = { id: 't1', agent: 'Claude Code', started: 'z', prompt: 'private', targets: [{ id: 'app/home.html' }], screen: null, comments: ['c2'] };
  const out = forOthers({ ...agentState(project), sessions: [mine, { ...mine, id: 's2', state: 'listening' }] }, [task]);
  assert.deepEqual(out.sessions.map((s) => s.id), ['s1', 't1']);
  assert.doesNotMatch(JSON.stringify(out), /secret|private|Running|iTerm/);
});

test('agents and apps are named as people know them', () => {
  assert.equal(nameOf({ name: 'claude-code' }), 'Claude Code');
  assert.equal(nameOf({ name: 'codex-mcp-client' }), 'Codex');
  assert.equal(nameOf({ name: 'cursor-vscode' }), 'Cursor');
  assert.equal(nameOf({ name: 'x', title: 'My <b>agent' }), 'My bagent');
  assert.equal(nameOf(), 'Your agent');
  assert.equal(appOf({ __CFBundleIdentifier: 'com.googlecode.iterm2' }), 'iTerm');
  assert.equal(appOf({ __CFBundleIdentifier: 'com.other', TERM_PROGRAM: 'Apple_Terminal' }), 'Terminal');
  assert.equal(appOf({}), null);
  const who = shellAgent({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'aaaa-bbbbcccc' });
  assert.deepEqual([who.agent, who.key], ['Claude Code', 'cli-claude-code-bbbbcccc']);
});
