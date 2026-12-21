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

test('archives, forgets and deletes several designs at once', async (t) => {
  const a = tempProject(t);
  const b = tempProject(t);
  const c = tempProject(t);
  for (const p of [a, b, c]) home.remember(p.repo);
  const ctx = await startHome({ port: 0 });
  t.after(() => ctx.close());
  const call = (method, body) => fetch(`${ctx.url}/api/home/designs`, { method, headers: { 'content-type': 'application/json', origin: ctx.url }, body: JSON.stringify(body) });
  const listed = () => home.designs().map((d) => d.repo);

  assert.equal((await call('PATCH', { repos: [a.repo, b.repo], archived: true })).status, 200);
  const archived = new Set(home.designs().filter((d) => d.archived).map((d) => d.repo));
  assert.deepEqual([a, b, c].map((p) => archived.has(p.repo)), [true, true, false]);

  // One unknown folder stops the whole request before anything changes.
  assert.equal((await call('DELETE', { repos: [a.repo, '/nowhere'], trash: true })).status, 400);
  assert.ok(fs.existsSync(a.root));
  assert.ok(listed().includes(a.repo));

  // A folder already gone only leaves the list.
  fs.rmSync(b.root, { recursive: true });
  const res = await (await call('DELETE', { repos: [a.repo, b.repo], trash: true })).json();
  assert.equal(res.trash.length, 2);
  assert.ok(fs.existsSync(path.join(res.trash[0], 'taste.json')));
  assert.equal(res.trash[1], null);
  assert.ok(!fs.existsSync(a.root));

  assert.equal((await call('DELETE', { repos: [c.repo] })).status, 200);
  assert.ok(fs.existsSync(c.root));
  for (const p of [a, b, c]) assert.ok(!listed().includes(p.repo));
});

test('keeps one row of tabs for every canvas, across projects', async (t) => {
  const tabs = await import('../src/core/tabs.js');
  const a = tempProject(t);
  const b = tempProject(t, { 'pages/moodboard/page.json': '{"title":"Moodboard"}', 'pages/moodboard/note.md': 'Calm' });
  home.remember(a.repo);
  home.remember(b.repo);
  const ctx = await startHome({ port: 0 });
  t.after(() => ctx.close());
  const put = (body) => fetch(`${ctx.url}/api/home/tabs`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: ctx.url }, body: JSON.stringify(body) });

  // The same tab twice is kept once, and a page name cannot climb out of its project.
  assert.equal((await put({ tabs: [{ repo: a.repo, page: 'app' }, { repo: b.repo, page: 'moodboard' }, { repo: a.repo, page: 'app' }, { repo: a.repo, page: '../x' }], active: { repo: b.repo, page: 'moodboard' } })).status, 200);
  const row = await (await fetch(`${ctx.url}/api/home/tabs`)).json();
  assert.deepEqual(
    row.tabs.map((x) => [x.repo, x.page, x.title]),
    [
      [a.repo, 'app', 'App'],
      [b.repo, 'moodboard', 'Moodboard'],
    ],
  );
  assert.deepEqual(row.active, { repo: b.repo, page: 'moodboard' });

  // A page that went away is marked, so the row can drop it.
  fs.rmSync(path.join(b.root, 'pages', 'moodboard'), { recursive: true });
  assert.ok(tabs.describeTabs().tabs[1].missing);

  // The + menu lists another project's pages, only for projects on the list.
  const pages = await (await fetch(`${ctx.url}/api/home/pages?repo=${encodeURIComponent(a.repo)}`)).json();
  assert.deepEqual(
    pages.pages.find((p) => p.slug === 'app'),
    { slug: 'app', title: 'App', icon: null, live: false },
  );
  assert.equal((await fetch(`${ctx.url}/api/home/pages?repo=${encodeURIComponent(os.tmpdir())}`)).status, 400);
});

test('keeps splits of open tabs, two to four panes each, and serves the split view', async (t) => {
  const tabs = await import('../src/core/tabs.js');
  const a = tempProject(t);
  const b = tempProject(t, { 'pages/moodboard/page.json': '{"title":"Moodboard"}', 'pages/moodboard/note.md': 'Calm' });
  home.remember(a.repo);
  home.remember(b.repo);
  const ctx = await startHome({ port: 0 });
  t.after(() => ctx.close());
  const put = (body) => fetch(`${ctx.url}/api/home/tabs`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: ctx.url }, body: JSON.stringify(body) });
  const A = { repo: a.repo, page: 'app' };
  const B = { repo: b.repo, page: 'moodboard' };
  const C = { repo: b.repo, page: 'app' };

  // Sizes that do not add up are scaled to; a pane that is no open tab, or already in a split, is dropped.
  await put({ tabs: [A, B, C], active: A, splits: [{ panes: [A, B, { repo: a.repo, page: 'gone' }], sizes: [3, 1, 5] }, { panes: [B, C], sizes: [1, 1] }] });
  let row = tabs.readTabs();
  assert.deepEqual(row.splits, [{ panes: [A, B], sizes: [0.75, 0.25] }]);

  // One pane is no split, and sizes that do not fit the panes become equal.
  await put({ tabs: [A, B, C], active: A, splits: [{ panes: [A], sizes: [1] }, { panes: [B, C], sizes: [1] }] });
  row = await (await fetch(`${ctx.url}/api/home/tabs`)).json();
  assert.deepEqual(row.splits, [{ panes: [B, C], sizes: [0.5, 0.5] }]);

  // Closing a tab of a split ends the split when one pane is left.
  await put({ tabs: [A, B], active: A, splits: row.splits });
  assert.deepEqual(tabs.readTabs().splits, []);

  // Every Taste server serves the split view's page.
  const page = await fetch(`${ctx.url}/split`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /split\/host\.js/);
});
