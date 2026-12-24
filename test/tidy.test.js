import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { patchLayout, readLayout, tidy, withLayout } from '../src/core/layout.js';
import { scan } from '../src/core/project.js';
import { makeVariants } from '../src/core/variants.js';
import { tidy as tidyPages } from '../src/ops/canvas.js';
import { createScreen, renameScreen, trash } from '../src/ops/files.js';
import { remember, settle } from '../src/ops/settle.js';
import { tempProject } from './helpers.js';

const SCREEN = '<main></main>\n';
/** A page `p` with these boxes, `{file: [x, y, w, h]}`. */
function pageOf(t, boxes) {
  const project = tempProject(t, Object.fromEntries(Object.keys(boxes).map((f) => [`pages/p/${f}`, SCREEN])));
  patchLayout(project, 'p', Object.fromEntries(Object.entries(boxes).map(([f, [x, y, w = 1440, h = 900]]) => [f, { x, y, w, h }])));
  return project;
}
const page = (project) => withLayout(project, scan(project).find((p) => p.slug === 'p'));
const at = (project) => Object.fromEntries(Object.entries(readLayout(project, 'p')).map(([f, b]) => [f, [b.x, b.y]]));

test('tidying closes the gaps between columns and rows, and keeps the rows', (t) => {
  // c.html was removed from the first row, and a whole row under it; the second row is not level.
  const project = pageOf(t, { 'b.html': [0, 0], 'a.html': [1560, 0], 'd.html': [4680, 0, 390], 'z.html': [300, 3600, 1440, 2000], 'e.html': [5000, 3700] });
  assert.equal(tidy(project, page(project)), 3);
  assert.deepEqual(at(project), { 'b.html': [0, 0], 'a.html': [1560, 0], 'd.html': [3120, 0], 'z.html': [0, 1200], 'e.html': [1560, 1200] });
  assert.equal(tidy(project, page(project)), 0, 'a page in order is left alone');
});

test('notes go along with their screen, and locked screens are passed by', (t) => {
  const project = pageOf(t, { 'a.html': [0, 0], 'b.html': [6000, 0], 'c.html': [0, 5000], 'n.note.md': [6000, 960, 260, 200], 'far.note.md': [0, 9000, 260, 200], 'l.html': [1560, 0, 390] });
  patchLayout(project, 'p', { 'l.html': { locked: true } });
  tidy(project, page(project));
  const now = at(project);
  assert.deepEqual(now['l.html'], [1560, 0]);
  assert.deepEqual(now['b.html'], [2070, 0]);
  assert.deepEqual(now['n.note.md'], [2070, 960]);
  assert.deepEqual(now['c.html'], [0, 1200]);
  assert.deepEqual(now['far.note.md'], [0, 9000]);
  assert.equal(tidy(project, page(project)), 0);
});

test('rows can be named, and what is left out follows', (t) => {
  const project = pageOf(t, { 'a.html': [0, 0], 'b.html': [1560, 0], 'c.html': [3120, 0] });
  assert.match(tidyPages(project, { page: 'p', rows: [['c.html', 'p/a.html']] }), /3 screens moved/);
  assert.deepEqual(at(project), { 'c.html': [0, 0], 'a.html': [1560, 0], 'b.html': [0, 1200] });
  assert.throws(() => tidyPages(project, { page: 'p', rows: [['app/home.html']] }), /not on the page/);
});

test('variants stay below their original', (t) => {
  const project = pageOf(t, { 'a.html': [0, 0], 'b.html': [3000, 0] });
  makeVariants(project, 'p/b.html', { count: 2 });
  tidy(project, page(project));
  const now = at(project);
  assert.deepEqual(now['b.html'], [1560, 0]);
  assert.deepEqual([now['b.v2.html'], now['b.v3.html']], [[1560, 1200], [3120, 1200]]);
});

test('screens added one by one fill the last row before they start another', (t) => {
  const project = pageOf(t, Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`a${i}.html`, [i * 1560, 0]])));
  for (const f of ['b1', 'b2', 'b3']) {
    fs.writeFileSync(path.join(project.root, `pages/p/${f}.html`), SCREEN);
    page(project);
  }
  const now = at(project);
  assert.deepEqual([now['b1.html'], now['b2.html'], now['b3.html']], [[0, 1200], [1560, 1200], [3120, 1200]]);
});

test('when an agent is done, the pages whose screens came or went are put in order, and no other', async (t) => {
  const project = pageOf(t, { 'a.html': [0, 0], 'b.html': [1560, 0], 'c.html': [3120, 0] });
  patchLayout(project, 'app', { 'home.html': { x: 70, y: 30, w: 390, h: 900 } });
  patchLayout(project, 'p', { 'c.html': { x: 4000 } });
  remember(project, 'taste_tree');
  assert.deepEqual(settle(project), []);

  await renameScreen(project, { item: 'p/c.html', name: 'Last' });
  assert.deepEqual(settle(project), [], 'a new name is no change: where the person put it stays');

  trash(project, { items: ['p/b.html'] });
  assert.match(settle(project).join(), /gaps were closed: 1 moved/);
  assert.equal(at(project)['last.html'][0], 1560);
  // Written as a file, with no tool.
  fs.rmSync(path.join(project.root, 'pages/p/a.html'));
  assert.equal(settle(project).length, 0, 'one screen alone has no gaps');
  assert.deepEqual(readLayout(project, 'app')['home.html'].x, 70);
  await createScreen(project, { page: 'p', name: 'New' });
  settle(project);
  assert.deepEqual(Object.values(at(project)).map(([, y]) => y), [0, 0], 'the new one stands in the same row');
});
