import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { denied } from '../cloud/src/roles.js';
import { assetFiles, isSynced, mergeComment, plan, syncedFiles } from '../src/core/share.js';
import { tempProject } from './helpers.js';

test('a file changed on one side goes to the other; on both, it is a conflict', () => {
  const base = { a: '1', b: '1', c: '1', d: '1', e: '1' };
  const local = { a: '2', b: '1', c: '3', e: '1', f: '1' };
  const cloud = { a: '1', b: '2', c: '4', d: '1', g: '1' };
  assert.deepEqual(plan(local, cloud, base), {
    push: ['a', 'f'],
    pull: ['b', 'g'],
    removeHere: ['e'],
    removeThere: ['d'],
    conflicts: ['c'],
  });
  // Deleted in the cloud but changed here: a conflict, not a loss.
  assert.deepEqual(plan({ x: '2' }, {}, { x: '1' }).conflicts, ['x']);
  // The same change on both sides is no change.
  assert.deepEqual(plan({ x: '2' }, { x: '2' }, { x: '1' }).conflicts, []);
});

test('two copies of a comment keep every reply and the newer status', () => {
  const at = (s) => `2026-01-01T00:00:0${s}.000Z`;
  const here = { id: 'c1', created: at(0), updated: at(3), status: 'addressed', thread: [{ by: 'agent', text: 'Done', at: at(3) }] };
  const there = { id: 'c1', created: at(0), updated: at(2), status: 'open', thread: [{ by: 'Ana', text: 'Bolder?', at: at(2) }] };
  const out = mergeComment(here, there);
  assert.equal(out.status, 'addressed');
  assert.deepEqual(out.thread.map((r) => r.by), ['Ana', 'agent']);
  // A reply both copies hold is kept once.
  assert.equal(mergeComment(out, here).thread.length, 2);
  // Two different comments that took the same number are not merged.
  assert.equal(mergeComment(here, { ...there, created: at(1) }), null);
});

test('syncs the taste folder but not its cache, and uploads what screens load', (t) => {
  const project = tempProject(t, {
    'pages/app/brand.html': '<!-- taste width=390 -->\n<img src="/logo.svg">\n',
    '.cache/shots/app/home.html.webp': 'shot',
  });
  const pub = path.join(project.repo, 'public');
  fs.mkdirSync(path.join(pub, 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(pub, 'logo.svg'), '<svg/>');
  fs.writeFileSync(path.join(pub, 'fonts', 'a.woff2'), 'font');
  fs.writeFileSync(path.join(pub, 'unused.png'), 'png');
  fs.mkdirSync(path.join(project.repo, 'src'));
  fs.writeFileSync(path.join(project.repo, 'src', 'app.css'), '@font-face { src: url("/fonts/a.woff2"); }\n.x { background: url(data:image/png;base64,AA) }');
  project.config.public = ['../public'];
  project.config.styles = ['../src/app.css'];

  const synced = [...syncedFiles(project).keys()];
  assert.ok(synced.includes('taste/pages/app/home.html'));
  assert.ok(synced.includes('taste/taste.json'));
  assert.ok(!synced.some((rel) => rel.includes('.cache')));
  assert.ok(!isSynced('taste/.cache/shots/x.webp') && !isSynced('taste/pages/a.html.tmp-1') && isSynced('taste/comments/c1.json'));

  const assets = [...assetFiles(project).keys()].sort();
  assert.deepEqual(assets, ['public/fonts/a.woff2', 'public/logo.svg', 'src/app.css', 'taste/.cache/shots/app/home.html.webp']);
});

test('a comment link comments; what needs the owner’s computer stays there', () => {
  assert.equal(denied('comment', 'GET /api/state'), null);
  assert.equal(denied('comment', 'POST /api/comments'), null);
  assert.match(denied('comment', 'PUT /api/layout'), /comment, not edit/);
  assert.equal(denied('edit', 'PUT /api/layout'), null);
  assert.match(denied('edit', 'POST /api/shot'), /owner/);
  assert.match(denied('owner', 'DELETE /api/share'), /owner/);
});
