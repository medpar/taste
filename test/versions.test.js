import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { itemPath } from '../src/core/project.js';
import { GAP, listVersions, readVersion, restoreVersion, versionTracker } from '../src/core/versions.js';
import { history } from '../src/ops/history.js';
import { tempProject } from './helpers.js';

test('a burst of edits leaves one version, and a restore can be undone', (t) => {
  const project = tempProject(t);
  const id = 'app/home.html';
  const file = itemPath(project, id);
  const first = fs.readFileSync(file, 'utf8');
  const track = versionTracker(project);
  const edit = (text, at) => {
    fs.writeFileSync(file, text);
    track.changed(id, at);
  };
  edit(first + '<p>one</p>', 1e12);
  edit(first + '<p>two</p>', 1e12 + 1000); // the same burst
  edit(first + '<p>three</p>', 1e12 + GAP + 5000); // a new one
  const list = listVersions(project, id).filter((x) => x.v !== 'head');
  assert.equal(list.length, 2);
  assert.equal(readVersion(project, id, list[1].v), first);
  assert.equal(readVersion(project, id, list[0].v), first + '<p>two</p>');

  restoreVersion(project, id, list[1].v);
  assert.equal(fs.readFileSync(file, 'utf8'), first);
  assert.equal(readVersion(project, id, listVersions(project, id)[0].v), first + '<p>three</p>');
  assert.match(history(project, { item: id }), /2 earlier versions of app\/home.html/);
});

test('variants sit below the original, and keeping one replaces it', async (t) => {
  const { makeVariants, keepVariant, variantsOf } = await import('../src/core/variants.js');
  const { readLayout } = await import('../src/core/layout.js');
  const { scan } = await import('../src/core/project.js');
  const { withLayout } = await import('../src/core/layout.js');
  const project = tempProject(t);
  for (const p of scan(project)) withLayout(project, p); // gives the original its box
  const made = makeVariants(project, 'app/home.html', { labels: ['Quieter', 'Bolder'] });
  assert.deepEqual(made.map((v) => v.id), ['app/home.v2.html', 'app/home.v3.html']);
  const layout = readLayout(project, 'app');
  assert.ok(layout['home.v2.html'].y > layout['home.html'].y + layout['home.html'].h);
  assert.equal(layout['home.v3.html'].y, layout['home.v2.html'].y);
  assert.deepEqual(variantsOf(project, 'app/home.html').map((v) => v.title), ['Quieter', 'Bolder']);

  fs.writeFileSync(itemPath(project, 'app/home.v3.html'), fs.readFileSync(itemPath(project, 'app/home.v3.html'), 'utf8').replace('Welcome', 'Hello'));
  keepVariant(project, 'app/home.v3.html');
  const kept = fs.readFileSync(itemPath(project, 'app/home.html'), 'utf8');
  assert.match(kept, /Hello/);
  assert.match(kept, /title="Home"/);
  assert.doesNotMatch(kept, /variant-of|label=/);
  assert.equal(variantsOf(project, 'app/home.html').length, 0);
  assert.equal(readVersion(project, 'app/home.html', listVersions(project, 'app/home.html')[0].v).includes('Welcome'), true);
});

test('a brief reaches the agent with the comments of its page', async (t) => {
  const { writeBrief, readBrief } = await import('../src/core/briefs.js');
  const { createComment } = await import('../src/core/comments.js');
  const { sendToAgent } = await import('../src/core/handoff.js');
  const { wait } = await import('../src/ops/handoff.js');
  const project = tempProject(t);
  writeBrief(project, 'app', 'Dispatchers plan the day. Calm and dense.');
  assert.equal(readBrief(project, 'app'), 'Dispatchers plan the day. Calm and dense.');
  createComment(project, { item: 'app/home.html', body: 'Quieter button' });
  sendToAgent(project, {});
  assert.match(await wait(project, { timeout: 1 }), /Brief of the app page[\s\S]*Calm and dense[\s\S]*Quieter button/);
  // An empty list sends only the note.
  assert.deepEqual(sendToAgent(project, { ids: [], note: 'Write the brief' }).ids, []);
  writeBrief(project, 'app', '');
  assert.equal(readBrief(project, 'app'), null);
});
