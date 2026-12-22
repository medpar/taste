import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { removeElements, unwrapElement, wrapElements } from '../src/core/elements.js';
import { patchLayout, readLayout, recordHeights, tidy, withLayout } from '../src/core/layout.js';
import { lockPage } from '../src/core/pages.js';
import { scan } from '../src/core/project.js';
import { editElements, versionOf } from '../src/core/source.js';
import { tempProject } from './helpers.js';

const read = (project, rel) => fs.readFileSync(path.join(project.root, 'pages', rel), 'utf8');
const BOXES = '<!-- taste width=390 title="Boxes" -->\n<main>\n  <div class="a" style="position: absolute; left: 40px; top: 60px">A</div>\n  <div class="b" style="position: absolute; left: 100px; top: 90px">B</div>\n  <p>Text</p>\n</main>\n';

test('several elements change in one write, and come back with one undo', (t) => {
  const project = tempProject(t, { 'pages/app/boxes.html': BOXES });
  const id = 'app/boxes.html';
  const src = read(project, id);
  const a = src.indexOf('<div class="a"');
  const b = src.indexOf('<div class="b"');
  const r = editElements(project, id, { version: versionOf(src), edits: [{ at: a, tag: 'div', style: { top: '20px' } }, { at: b, tag: 'div', style: { top: '20px' }, attrs: { 'data-locked': 'true' } }] });
  const now = read(project, id);
  assert.equal(r.previous, src);
  assert.match(now, /class="a" style="position: absolute; left: 40px; top: 20px"/);
  assert.match(now, /class="b" style="position: absolute; left: 100px; top: 20px" data-locked="true"/);
  assert.equal(r.version, versionOf(now));
});

test('a group wraps side-by-side elements, keeps absolute ones in place, and ungroups', (t) => {
  const project = tempProject(t, { 'pages/app/boxes.html': BOXES });
  const id = 'app/boxes.html';
  const src = read(project, id);
  const from = [
    { at: src.indexOf('<div class="a"'), tag: 'div', style: { left: '0px', top: '0px' } },
    { at: src.indexOf('<div class="b"'), tag: 'div', style: { left: '60px', top: '30px' } },
  ];
  const r = wrapElements(project, id, { from, html: '<div data-layer="Frame" style="position: absolute; left: 40px; top: 60px">', version: versionOf(src) });
  const grouped = read(project, id);
  assert.equal(grouped.indexOf('<div data-layer="Frame"'), r.at);
  assert.match(grouped, /<div data-layer="Frame" style="position: absolute; left: 40px; top: 60px">\n {4}<div class="a" style="position: absolute; left: 0px; top: 0px">A<\/div>\n {4}<div class="b" style="position: absolute; left: 60px; top: 30px">B<\/div>\n {2}<\/div>\n {2}<p>Text<\/p>/);

  const inside = grouped.indexOf('<div class="a"');
  assert.throws(() => wrapElements(project, id, { from: [{ at: r.at, tag: 'div' }, { at: inside, tag: 'div' }] }), /side by side/);

  unwrapElement(project, id, { at: r.at, tag: 'div' });
  const back = read(project, id);
  assert.doesNotMatch(back, /data-layer="Frame"/);
  assert.match(back, /<main>\n {2}<div class="a"[^>]*>A<\/div>\n {2}<div class="b"[^>]*>B<\/div>\n {2}<p>Text<\/p>/);
});

test('grouping in a JSX draft writes JSX', (t) => {
  const project = tempProject(t, { 'pages/app/card.jsx': 'export default () => (\n  <div>\n    <p>One</p>\n    <p>Two</p>\n  </div>\n);\n' });
  const id = 'app/card.jsx';
  const src = read(project, id);
  const one = src.indexOf('<p>One');
  wrapElements(project, id, { from: [{ at: one, tag: 'p' }, { at: src.indexOf('<p>Two'), tag: 'p' }], html: '<div data-layer="Frame" style="display: flex; gap: 8px">' });
  assert.match(read(project, id), /<div data-layer="Frame" style=\{\{ display: 'flex', gap: 8 \}\}>/);
});

test('several elements are deleted at once', (t) => {
  const project = tempProject(t, { 'pages/app/boxes.html': BOXES });
  const id = 'app/boxes.html';
  const src = read(project, id);
  removeElements(project, id, { from: [{ at: src.indexOf('<div class="a"'), tag: 'div' }, { at: src.indexOf('<p>'), tag: 'p' }], version: versionOf(src) });
  const now = read(project, id);
  assert.doesNotMatch(now, /class="a"|<p>/);
  assert.match(now, /class="b"/);
});

test('locked screens and locked pages keep their place', (t) => {
  const project = tempProject(t, { 'pages/app/second.html': '<!-- taste width=390 title="Second" -->\n<main></main>\n' });
  const page = () => scan(project).find((p) => p.slug === 'app');
  withLayout(project, page());
  patchLayout(project, 'app', { 'home.html': { x: 5000, y: 5000, locked: true }, 'second.html': { x: 9000, y: 40 } });
  const items = withLayout(project, page()).items;
  assert.equal(items.find((i) => i.file === 'home.html').locked, true);
  assert.equal(items.find((i) => i.file === 'second.html').locked, undefined);
  tidy(project, page());
  const after = withLayout(project, page()).items;
  assert.equal(after.find((i) => i.file === 'home.html').x, 5000, 'a locked screen is not tidied');

  patchLayout(project, 'app', { 'home.html': { locked: false } });
  assert.equal(withLayout(project, page()).items.find((i) => i.file === 'home.html').locked, undefined);

  lockPage(project, 'app', true);
  assert.equal(page().locked, true);
  assert.equal(tidy(project, page()), 0, 'nothing on a locked page moves');
  lockPage(project, 'app', false);
  assert.equal(page().locked, false);
});

test('a screen that grows pushes the rows under it down', (t) => {
  const project = tempProject(t);
  const at = (x, y, h = 900, more = {}) => ({ x, y, w: 1440, h, ...more });
  const set = (boxes) => patchLayout(project, 'app', boxes);
  const ys = () => Object.fromEntries(Object.entries(readLayout(project, 'app')).map(([k, b]) => [k, b.y]));
  set({ 'a.html': at(0, 0), 'b.html': at(1560, 0), 'on.note.md': { x: 100, y: 700, w: 260, h: 100 }, 'c.html': at(0, 1200), 'd.html': at(1560, 1190), 'e.html': at(0, 2400) });

  recordHeights(project, 'app', { 'a.html': 1000 });
  assert.deepEqual(ys(), { 'a.html': 0, 'b.html': 0, 'on.note.md': 700, 'c.html': 1200, 'd.html': 1190, 'e.html': 2400 }, 'there is still room');

  recordHeights(project, 'app', { 'a.html': 3000 });
  assert.deepEqual(ys(), { 'a.html': 0, 'b.html': 0, 'on.note.md': 700, 'c.html': 3200, 'd.html': 3190, 'e.html': 4400 }, 'rows move together');

  recordHeights(project, 'app', { 'c.html': 1500, 'd.html': 2000 });
  const after = readLayout(project, 'app');
  assert.ok(after['e.html'].y >= after['c.html'].y + 1500 + 120, 'several at once');

  recordHeights(project, 'app', { 'a.html': 900 });
  assert.equal(ys()['c.html'], 3200, 'one that shrinks moves nothing');

  set({ 'c.html': { locked: true } });
  recordHeights(project, 'app', { 'a.html': 5000 });
  assert.equal(ys()['c.html'], 3200, 'a locked screen stays');

  lockPage(project, 'app', true);
  const before = ys();
  recordHeights(project, 'app', { 'b.html': 9000 });
  assert.deepEqual(ys(), before, 'nothing on a locked page moves');
  assert.equal(readLayout(project, 'app')['b.html'].h, 9000);
});
