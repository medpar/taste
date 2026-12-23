import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createComment, digest, listComments, replyComment, updateComment } from '../src/core/comments.js';
import { annotateJsx, annotateLines, formatHtml, isFullDocument, wrapFragment } from '../src/core/html.js';
import { addNote, duplicateItem, removeItems, renameItem } from '../src/core/items.js';
import { patchLayout } from '../src/core/layout.js';
import { resolveItem, scan } from '../src/core/project.js';
import { pagesOf } from '../src/server/state.js';
import { tempProject } from './helpers.js';

test('scans pages and reads the meta comment of a screen', (t) => {
  const project = tempProject(t);
  const [page] = scan(project);
  assert.equal(page.slug, 'app');
  const [home] = page.items;
  assert.deepEqual([home.id, home.kind, home.title, home.width], ['app/home.html', 'html', 'Home', 390]);
  assert.equal(resolveItem(project, 'home').id, 'app/home.html');
});

test('marks every element with the line it is written on', () => {
  const out = annotateLines('<main>\n  <h1 class="a">Hi</h1>\n  <!-- <p>no</p> -->\n  <img src="x.png">\n</main>');
  assert.match(out, /<main data-tl="1:\d+">/);
  assert.match(out, /<h1 class="a" data-tl="2:\d+">/);
  assert.match(out, /<img[^>]*data-tl="4:\d+"/);
  assert.ok(!/<p data-tl/.test(out));
  assert.match(annotateJsx('export default () => (\n  <div>\n    <Button kind="x" />\n  </div>\n);'), /<div data-tl="2:\d+">/);
  // Single-line input with no newlines stays exact and linear-time.
  const oneLine = annotateLines('<main><h1>Title</h1><p>Body</p></main>');
  assert.match(oneLine, /<main data-tl="1:0"><h1 data-tl="1:6">Title<\/h1><p data-tl="1:20">Body<\/p><\/main>/);
  const formatted = formatHtml('<main>  <section><h1>Hi</h1>   <p>hello</p></section><pre>keep  spaces</pre></main>');
  assert.equal(formatted, '<main>\n  <section>\n    <h1>Hi</h1>\n    <p>hello</p>\n  </section>\n  <pre>keep  spaces</pre>\n</main>\n');
});

test('wraps a fragment with the project styles and the tokens last', () => {
  const doc = wrapFragment({ body: '<p>x</p>', title: 'T', styles: ['/repo/a.css'], tokensVersion: 7 });
  assert.ok(doc.indexOf('/repo/a.css') < doc.indexOf('/tokens.css'));
  assert.match(doc, /frame-agent\.js/);
});

test('places new items in a row and keeps a resize made on the canvas', (t) => {
  const project = tempProject(t, { 'pages/app/second.html': '<p>two</p>' });
  let [page] = pagesOf(project);
  const [a, b] = page.items;
  assert.equal(a.w, 390);
  assert.ok(b.x >= a.x + a.w, 'the second screen sits to the right of the first');
  patchLayout(project, 'app', { 'home.html': { w: 768 } });
  [page] = pagesOf(project);
  assert.equal(page.items[0].w, 768);
});

test('a comment goes open, addressed, closed and stays attached through a rename', (t) => {
  const project = tempProject(t);
  const c = createComment(project, { item: 'app/home.html', anchor: { tag: 'button', classes: 'btn primary', text: 'Start', line: 4 }, body: 'Make it quieter' });
  assert.equal(c.id, 'c1');
  const text = digest(project, listComments(project));
  assert.match(text, /c1 \[open\] taste\/pages\/app\/home\.html:4 {2}<button\.btn\.primary> "Start"/);

  // The line follows the element when the file is edited above it.
  const file = path.join(project.root, 'pages/app/home.html');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('<main>', '<main>\n  <p>New</p>'));
  assert.match(digest(project, listComments(project)), /home\.html:5 /);

  replyComment(project, 'c1', { by: 'agent', text: 'Ghost style now', status: 'addressed' });
  assert.equal(listComments(project, { status: 'addressed' }).length, 1);
  const id = renameItem(project, 'app/home.html', 'Landing');
  assert.equal(listComments(project)[0].item, id);
  updateComment(project, 'c1', { status: 'closed' });
  assert.equal(listComments(project, { status: 'open' }).length, 0);
});

test('notes, duplicates and removal are plain file operations', (t) => {
  const project = tempProject(t);
  const note = addNote(project, { page: 'app', text: 'Keep it dense', box: { x: 10, y: 20, w: 260, h: 200 } });
  assert.equal(fs.readFileSync(path.join(project.root, 'pages', note), 'utf8'), 'Keep it dense');
  const copy = duplicateItem(project, 'app/home.html');
  assert.ok(fs.existsSync(path.join(project.root, 'pages', copy)));
  removeItems(project, [copy, note]);
  assert.equal(scan(project)[0].items.length, 1);
  // A screen that names itself in its first line keeps that name in step with a rename.
  const titled = path.join(project.root, 'pages/app/home.html');
  fs.writeFileSync(titled, '<!-- taste width=390 title="Home" -->\n<main></main>');
  const renamed = renameItem(project, 'app/home.html', 'Start, phone');
  assert.equal(renamed, 'app/start-phone.html');
  assert.match(fs.readFileSync(path.join(project.root, 'pages', renamed), 'utf8'), /^<!-- taste width=390 title="Start, phone" -->\n<main>/);
  assert.ok(fs.existsSync(path.join(project.root, '.cache/trash')), 'removed files are kept in the trash');
});

test('a whole page is told from a fragment, however many comments the screen has', () => {
  for (const s of ['<!doctype html><p>', ' \n<HTML lang="en">', '<!-- taste width=390 -->\n<!-- a --><!DOCTYPE html>']) assert.ok(isFullDocument(s), s);
  for (const s of ['', '<div>', '<htmlx>', 'text <html>', '<!-- a --><div><html>', '<!-- <html>', '<!-- a --> x <!-- b --><html>']) assert.ok(!isFullDocument(s), s);
  const t = performance.now();
  assert.ok(!isFullDocument('<!-- a -->\n'.repeat(5000) + '<div>'));
  assert.ok(performance.now() - t < 1000, 'it does not get slower with each one');
});
