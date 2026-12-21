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

test('asks for short replies, and says so when one runs long', async (t) => {
  const { address } = await import('../src/ops/review.js');
  const project = tempProject(t);
  const a = createComment(project, { item: 'app/home.html', body: 'Quieter button' });
  const b = createComment(project, { item: 'app/home.html', body: 'Bigger title' });
  assert.equal(address(project, { ids: [a.id], text: '- Made the button secondary\n- Smaller label' }), `${a.id} marked as addressed. Waiting for review.`);
  const long = 'All v2 screens: pages now sit in a 1040px column (new token --container-page; traces keep the full width). Descriptions under page and section titles are gone; facts that mattered moved into the page (evaluation and result show them as a small facts list).';
  assert.match(address(project, { ids: [b.id], text: long }), /That reply is long \(\d+ words\)\. Keep the next ones to 1 to 3 short bullets/);
  // The digest and the MCP say how to reply before the agent writes one.
  const { comments } = await import('../src/ops/review.js');
  const { TOOLS } = await import('../src/mcp/tools.js');
  createComment(project, { item: 'app/home.html', body: 'Tighter spacing' });
  assert.match(comments(project, {}), /1 to 3 short bullets/);
  assert.match(JSON.stringify(TOOLS.find((x) => x.name === 'taste_comment_update').inputSchema), /short bullets/);
});
