import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// The dashboard keeps its list in TASTE_HOME and deletes into TASTE_TRASH: both are set before Taste loads.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-home-test-'));
process.env.TASTE_HOME = path.join(scratch, 'home');
process.env.TASTE_TRASH = path.join(scratch, 'trash');
test.after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const home = await import('../src/core/home.js');
const { startHome } = await import('../src/server/home.js');
const { tempProject } = await import('./helpers.js');

test('lists the designs opened here, archives one and moves another to the Trash', (t) => {
  const a = tempProject(t);
  const b = tempProject(t);
  home.remember(a.root);
  home.remember(b.repo);
  let list = home.designs();
  assert.deepEqual(
    list.map((d) => d.repo),
    [b.repo, a.repo],
  );
  assert.equal(list[0].screens, 1);
  assert.equal(list[0].name, 'Test');

  home.archive(a.repo);
  assert.ok(home.designs().find((d) => d.repo === a.repo).archived);
  home.archive(a.repo, false);
  assert.equal(home.designs().find((d) => d.repo === a.repo).archived, null);

  const to = home.trash(b.repo);
  assert.ok(fs.existsSync(path.join(to, 'taste.json')));
  assert.ok(!fs.existsSync(b.root));
  // Only the taste folder goes: the project around it stays.
  assert.ok(fs.existsSync(b.repo));
  list = home.designs();
  assert.deepEqual(
    list.map((d) => d.repo),
    [a.repo],
  );
  assert.throws(() => home.archive(b.repo), /does not know/);
});

test('the dashboard server answers only this machine and its own pages', async (t) => {
  const a = tempProject(t);
  home.remember(a.repo);
  const ctx = await startHome({ port: 0 });
  t.after(() => ctx.close());
  const state = await (await fetch(`${ctx.url}/api/home`)).json();
  assert.ok(state.designs.some((d) => d.repo === a.repo));
  assert.match(await (await fetch(ctx.url)).text(), /home\/app\.js/);

  const patch = (origin) => fetch(`${ctx.url}/api/home/designs`, { method: 'PATCH', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ repo: a.repo, archived: true }) });
  assert.equal((await patch('https://example.com')).status, 403);
  assert.equal((await patch(ctx.url)).status, 200);
  assert.ok(home.designs().find((d) => d.repo === a.repo).archived);
  // Covers come only from designs on the list, and only from their thumbnails.
  assert.equal((await fetch(`${ctx.url}/home/cover?repo=${encodeURIComponent(a.repo)}&id=../../taste.json`)).status, 404);
});
