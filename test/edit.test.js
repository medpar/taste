import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { formatStyles, formatTree } from '../src/core/inspect.js';
import { duplicateElement, insertElement, moveElements, removeElement, swapElements } from '../src/core/elements.js';
import { addDraft, copyItem, removeItems, restoreItems } from '../src/core/items.js';
import { orderPages, removePage, renamePage, restorePage } from '../src/core/pages.js';
import { scan } from '../src/core/project.js';
import { editElement, restoreFile, versionOf } from '../src/core/source.js';
import { tempProject } from './helpers.js';

const read = (project, rel) => fs.readFileSync(path.join(project.root, 'pages', rel), 'utf8');

test('an edit on the canvas touches only the tag it was made on', (t) => {
  const project = tempProject(t);
  const id = 'app/home.html';
  const src = read(project, id);
  const h1 = src.indexOf('<h1');
  const btn = src.indexOf('<button');

  const r = editElement(project, id, { at: h1, tag: 'h1', text: 'Hello & welcome', version: versionOf(src) });
  assert.equal(r.previous, src);
  assert.match(read(project, id), /<h1>Hello &amp; welcome<\/h1>/);

  const now = read(project, id);
  editElement(project, id, { at: now.indexOf('<button'), tag: 'button', style: { 'font-size': '18px', color: 'red' } });
  editElement(project, id, { at: read(project, id).indexOf('<button'), tag: 'button', style: { color: null }, classes: 'btn ghost' });
  assert.match(read(project, id), /<button class="btn ghost" style="font-size: 18px">Start<\/button>/);
  assert.equal(read(project, id).split('\n')[0], src.split('\n')[0], 'the rest of the file is untouched');

  assert.throws(() => editElement(project, id, { at: btn, tag: 'h1', text: 'x' }), /moved/);
  assert.throws(() => editElement(project, id, { at: 0, tag: 'main', text: 'x', version: 'stale' }), /changed/);
  const main = read(project, id).indexOf('<main');
  assert.throws(() => editElement(project, id, { at: main, tag: 'main', text: 'x' }), /other elements/);

  const before = read(project, id);
  restoreFile(project, id, { content: src, expect: versionOf(before) });
  assert.equal(read(project, id), src);
  assert.throws(() => restoreFile(project, id, { content: before, expect: 'stale' }), /changed since/);
});

test('JSX keeps computed classes and writes styles into the style object', (t) => {
  const project = tempProject(t, { 'pages/app/card.tsx': 'export default () => (\n  <div className={styles.card}>\n    <p className="lead">Hi</p>\n  </div>\n);\n' });
  const id = 'app/card.tsx';
  const src = read(project, id);
  assert.throws(() => editElement(project, id, { at: src.indexOf('<div'), tag: 'div', classes: 'x' }), /computed in code/);
  editElement(project, id, { at: src.indexOf('<p'), tag: 'p', text: 'Use {braces}', classes: 'lead big' });
  assert.match(read(project, id), /<p className="lead big">Use \{'\{'\}braces\{'\}'\}<\/p>/);
  editElement(project, id, { at: src.indexOf('<p'), tag: 'p', style: { color: 'red', 'font-size': '18px' } });
  assert.match(read(project, id), /<p className="lead big" style=\{\{ color: 'red', fontSize: 18 \}\}>/);
  editElement(project, id, { at: src.indexOf('<p'), tag: 'p', style: { color: null, fontSize: null } });
  assert.match(read(project, id), /<p className="lead big">/);
});

test('drafts, copies across pages and an undoable delete', (t) => {
  const project = tempProject(t, { 'pages/other/page.json': '{}' });
  const draft = addDraft(project, { page: 'app', title: 'Sign in', width: 390, height: 600, box: { x: 0, y: 0, w: 390, h: 600 } });
  assert.match(read(project, draft), /^<!-- taste width=390 height=600 title="Sign in" -->/);
  const moved = copyItem(project, 'app/home.html', { page: 'other', box: { x: 40, y: 40, w: 390, h: 800 } });
  assert.equal(moved, 'other/home.html');
  const same = copyItem(project, 'app/home.html');
  assert.match(same, /^app\/home-copy\.html$/);

  const record = removeItems(project, [draft, same]);
  assert.equal(scan(project).find((p) => p.slug === 'app').items.length, 1);
  restoreItems(project, record);
  assert.equal(scan(project).find((p) => p.slug === 'app').items.length, 3);
});

test('pages are renamed, ordered, and come back from the trash', (t) => {
  const project = tempProject(t, { 'pages/second/a.html': '<p>a</p>' });
  renamePage(project, 'second', 'Flows');
  orderPages(project, ['second', 'app']);
  const count = scan(project).length;
  assert.deepEqual(scan(project).map((p) => p.title).slice(0, 2), ['Flows', 'App']);
  const record = removePage(project, 'second');
  assert.equal(scan(project).length, count - 1);
  restorePage(project, record);
  assert.equal(scan(project).length, count);
  assert.throws(() => renamePage(project, '../x', 'Nope'), /Not a page/);
});

test('inspect output is short enough to read in one call', () => {
  const item = { id: 'app/home.html', kind: 'html' };
  const tree = formatTree(item, { nodes: [{ d: 0, tag: 'main', cls: '', layer: 'Screen', w: 390, h: 800, tl: '2:40', text: '' }, { d: 1, tag: 'h1', cls: 'title', w: 300, h: 40, tl: '3:49', text: 'Welcome' }] });
  assert.equal(tree, 'app/home.html  (html)\n  main [Screen] 390x800 @2:40\n    h1.title 300x40 @3:49 "Welcome"');
  const styles = formatStyles(item, 'h1', { tag: 'h1', classes: 'title', rect: [16, 24, 300, 40], line: 3, text: 'Welcome', inline: '', styles: { color: 'rgb(0, 0, 0)', 'font-size': '32px' }, match: { color: ['--ink'] } });
  assert.match(styles, /color: rgb\(0, 0, 0\)   = var\(--ink\)/);
  assert.match(styles, /font-size: 32px$/m);
});

test('elements are deleted, duplicated, inserted and reordered in place', (t) => {
  const project = tempProject(t);
  const id = 'app/home.html';
  const src = read(project, id);
  const h1 = src.indexOf('<h1');

  const dup = duplicateElement(project, id, { at: h1, tag: 'h1' });
  assert.equal(read(project, id), src.replace('  <h1>Welcome</h1>\n', '  <h1>Welcome</h1>\n  <h1>Welcome</h1>\n'));
  assert.equal(read(project, id).slice(dup.at, dup.at + 3), '<h1');
  removeElement(project, id, { at: dup.at, tag: 'h1' });
  assert.equal(read(project, id), src);

  const main = src.indexOf('<main');
  const ins = insertElement(project, id, { at: main, tag: 'main', html: '<p data-layer="Text">Hi</p>' });
  assert.match(read(project, id), /  <button class="btn primary">Start<\/button>\n  <p data-layer="Text">Hi<\/p>\n<\/main>/);
  assert.equal(read(project, id).slice(ins.at, ins.at + 2), '<p');
  const after = insertElement(project, id, { at: read(project, id).indexOf('<h1'), tag: 'h1', html: '<hr>', where: 'after' });
  assert.match(read(project, id), /<h1>Welcome<\/h1>\n  <hr>\n/);
  assert.equal(after.tag, 'hr');

  const now = read(project, id);
  const swapped = swapElements(project, id, { at: now.indexOf('<h1'), tag: 'h1', with: { at: now.indexOf('<hr'), tag: 'hr' } });
  assert.match(read(project, id), /<main>\n  <hr>\n  <h1>Welcome<\/h1>/);
  assert.equal(read(project, id).slice(swapped.at, swapped.at + 3), '<h1');
  assert.throws(() => swapElements(project, id, { at: read(project, id).indexOf('<main'), tag: 'main', with: { at: read(project, id).indexOf('<h1'), tag: 'h1' } }), /sibling/);
  assert.throws(() => insertElement(project, id, { at: 0, tag: 'main', html: 'text' }), /Only an element|moved/);

  // Moving an element with new inline styles applies those styles in place.
  const beforeMove = read(project, id);
  moveElements(project, id, {
    from: [{ at: beforeMove.indexOf('<h1'), tag: 'h1', style: { left: '12px', top: '24px' } }],
    to: { at: beforeMove.indexOf('<button'), tag: 'button' },
    where: 'after',
  });
  assert.match(read(project, id), /<button class="btn primary">Start<\/button>\n  <h1 style="left: 12px; top: 24px">Welcome<\/h1>/);
});
