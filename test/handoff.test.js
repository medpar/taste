import assert from 'node:assert/strict';
import test from 'node:test';
import { createComment } from '../src/core/comments.js';
import { agentState, sendToAgent, waitForHandoff } from '../src/core/handoff.js';
import { wait } from '../src/ops/handoff.js';
import { tempProject } from './helpers.js';

test('comments sent from the canvas reach an agent that waits, once', async (t) => {
  const project = tempProject(t);
  const a = createComment(project, { item: 'app/home.html', body: 'Quieter button' });
  createComment(project, { item: 'app/home.html', body: 'Bigger title' });
  const waiting = waitForHandoff(project, { timeout: 5 });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(agentState(project).listening, 1);
  sendToAgent(project, { ids: [a.id], note: 'Try two versions' });
  const h = await waiting;
  assert.deepEqual(h.ids, [a.id]);
  assert.deepEqual(h.notes, ['Try two versions']);
  assert.equal(agentState(project).listening, 0);
  assert.equal(agentState(project).pending, null);
});

test('what was sent while no agent listened is waiting for the next one', async (t) => {
  const project = tempProject(t);
  createComment(project, { item: 'app/home.html', body: 'Quieter button' });
  sendToAgent(project, {});
  assert.equal(agentState(project).pending.count, 1);
  const text = await wait(project, { timeout: 1 });
  assert.match(text, /1 comment from the canvas/);
  assert.match(text, /Quieter button/);
  assert.match(await wait(project, { timeout: 1 }), /Nothing was sent/);
});
