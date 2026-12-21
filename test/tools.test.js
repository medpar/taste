import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { duplicateElements, moveElements, replaceElement } from '../src/core/elements.js';
import { ask } from '../src/ops/tasks.js';
import { startServer } from '../src/server/index.js';
import { calc } from '../ui/js/calc.js';
import { tempProject } from './helpers.js';

const LIST = '<!-- taste width=390 title="List" -->\n<ul>\n  <li>One</li>\n  <li>Two</li>\n  <li>Three</li>\n</ul>\n';
const read = (project, f) => fs.readFileSync(path.join(project.root, 'pages/app', f), 'utf8');
const li = (text, body = LIST) => ({ at: body.indexOf(`<li>${text}`), tag: 'li' });

test('several elements are duplicated at once, each right after itself', (t) => {
  const project = tempProject(t, { 'pages/app/list.html': LIST });
  const r = duplicateElements(project, 'app/list.html', { from: [li('Three'), li('One')] });
  const out = read(project, 'list.html');
  assert.deepEqual(out.match(/<li>\w+/g), ['<li>One', '<li>One', '<li>Two', '<li>Three', '<li>Three']);
  for (const at of r.ats) assert.equal(out.slice(at, at + 4), '<li>');
});

test('a copy brings its own place, and the original keeps its styles', (t) => {
  const project = tempProject(t, { 'pages/app/list.html': LIST });
  duplicateElements(project, 'app/list.html', { from: [{ ...li('Two'), style: { left: '40px' } }] });
  assert.match(read(project, 'list.html'), /<li>Two<\/li>\n {2}<li style="left: 40px;?">Two<\/li>/);
});

test('moving with copy leaves the element where it was', (t) => {
  const project = tempProject(t, { 'pages/app/list.html': LIST });
  moveElements(project, 'app/list.html', { from: [li('One')], to: li('Three'), where: 'after', copy: true });
  assert.deepEqual(read(project, 'list.html').match(/<li>\w+/g), ['<li>One', '<li>Two', '<li>Three', '<li>One']);
});

test('HTML pasted into a JSX screen becomes JSX', (t) => {
  const body = '// taste width=390 title="Card"\nexport default () => (\n  <main>\n    <p>Old</p>\n  </main>\n);\n';
  const project = tempProject(t, { 'pages/app/card.jsx': body });
  replaceElement(project, 'app/card.jsx', { at: body.indexOf('<p>'), tag: 'p', html: '<p class="note" style="margin-top: 4px">New</p>' });
  const out = read(project, 'card.jsx');
  assert.match(out, /<p className="note" style=\{\{ marginTop: 4 \}\}>New<\/p>/);
  assert.doesNotMatch(out, /Old/);
});

test('number fields work out sums and leave everything else alone', () => {
  for (const [text, value] of [['16*2', 32], ['(100 - 24) / 3', 25.33], ['50px + 8', 58], ['12 × 4', 48], ['-4 + 10', 6], ['2+3*4', 14]]) assert.equal(calc(text), value, text);
  for (const text of ['24', '-24', 'auto', '50%', 'var(--space-2)', '10/0', '4 +', 'calc(1px + 2px)', '1rem*2']) assert.equal(calc(text), null, text);
});

test('markup is copied as JSX, and a picture is saved without a way out of its folder', async (t) => {
  const project = tempProject(t, { 'pages/app/list.html': LIST });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-home-'));
  const was = process.env.HOME;
  process.env.HOME = home;
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  t.after(async () => {
    process.env.HOME = was;
    await ctx.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const post = (url, body, type = 'application/json') => fetch(ctx.url + url, { method: 'POST', headers: { 'content-type': type }, body });
  const home1 = read(project, 'home.html');
  const { code } = await (await post('/api/code', JSON.stringify({ id: 'app/home.html', nodes: [{ at: home1.indexOf('<button'), tag: 'button' }], format: 'jsx' }))).json();
  assert.match(code, /className="btn primary"/);

  assert.equal((await post('/api/capture?name=x', Buffer.from('not a picture'), 'image/png')).status, 400);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(16)]);
  const { file } = await (await post(`/api/capture?name=${encodeURIComponent('../../etc/Departures')}`, png, 'image/png')).json();
  assert.equal(path.dirname(file), path.join(home, 'Downloads', 'Taste'));
  assert.ok(fs.readFileSync(file).equals(png));
});

test('an agent on a task cannot hand it to another one', async (t) => {
  process.env.TASTE_TASK = 't1';
  t.after(() => delete process.env.TASTE_TASK);
  await assert.rejects(ask(tempProject(t), { prompt: 'Do it' }), /do it yourself/);
});
