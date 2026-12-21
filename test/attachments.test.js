import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { attachmentHeaders, attachmentPath, cleanFiles, cleanRefs, imageFiles, saveAttachment } from '../src/core/attachments.js';
import { createComment, deleteComment, digest, getComment, listComments, replyComment, sweepFiles } from '../src/core/comments.js';
import { comments } from '../src/ops/review.js';
import { tempProject } from './helpers.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c50000000049454e44ae426082', 'hex');

test('a pasted file is stored under comments/files and named by the comment', (t) => {
  const project = tempProject(t);
  const f = saveAttachment(project, { name: 'Screen Shot 2026.png', type: 'image/png', data: PNG });
  assert.match(f.path, /^comments\/files\/screen-shot-2026-[a-z0-9]+\.png$/);
  assert.equal(f.type, 'image/png');
  assert.ok(fs.existsSync(path.join(project.root, f.path)));
  const pasted = saveAttachment(project, { type: 'image/png', data: PNG });
  assert.match(pasted.path, /pasted-image-.*\.png$/);
  const c = createComment(project, { item: 'app/home.html', body: '', files: [f] });
  assert.equal(getComment(project, c.id).files[0].path, f.path);
  assert.throws(() => saveAttachment(project, { name: 'x', data: Buffer.alloc(0) }), /empty/);
});

test('a comment keeps only files inside comments/files and well-formed mentions', () => {
  assert.deepEqual(cleanFiles([{ path: '../../etc/passwd' }, { path: 'comments/files/../x' }, { path: 'pages/app/home.html' }]), []);
  assert.equal(cleanFiles([{ path: 'comments/files/a.png', name: 'a.png' }]).length, 1);
  const refs = cleanRefs([{ kind: 'screen', label: 'Home', id: 'app/home.html' }, { kind: 'nope', label: 'x' }, { kind: 'page', label: ' ' }, { kind: 'element', label: 'Save', item: 'app/home.html', anchor: { selector: 'button', line: 7, evil: 1 } }]);
  assert.deepEqual(refs, [
    { kind: 'screen', label: 'Home', id: 'app/home.html' },
    { kind: 'element', label: 'Save', item: 'app/home.html', anchor: { selector: 'button', line: 7 } },
  ]);
  assert.equal(attachmentPath({ root: '/p' }, '../x'), null);
  assert.equal(attachmentPath({ root: '/p' }, '.hidden'), null);
});

test('the agent reads the files and what each @mention points at', (t) => {
  const project = tempProject(t);
  const f = saveAttachment(project, { name: 'ref.png', type: 'image/png', data: PNG });
  const c = createComment(project, {
    item: 'app/home.html',
    body: 'Like @Settings, in @accent',
    files: [f],
    refs: [
      { kind: 'screen', label: 'Settings', id: 'app/settings.html' },
      { kind: 'token', label: 'accent', id: '--accent' },
    ],
  });
  const spec = saveAttachment(project, { name: 'spec.pdf', type: 'application/pdf', data: Buffer.from('%PDF') });
  replyComment(project, c.id, { by: 'you', text: 'And @Save', files: [spec], refs: [{ kind: 'element', label: 'Save', item: 'app/home.html', anchor: { tag: 'button', text: 'Save', line: 7 } }] });
  const text = digest(project, listComments(project));
  assert.match(text, new RegExp(`file: taste/${f.path}  \\(image`));
  assert.match(text, /@Settings → screen taste\/pages\/app\/settings\.html/);
  assert.match(text, /@accent → token --accent/);
  assert.match(text, /> you: And @Save\n    file: taste\/comments\/files\/spec-.*\.pdf/);
  assert.match(text, /@Save → element in taste\/pages\/app\/home\.html:7  <button> "Save"/);
  // Through the MCP, pasted images come along.
  const out = comments(project, { images: true });
  assert.equal(out.images.length, 1);
  assert.deepEqual(imageFiles(project, listComments(project)), out.images);
});

test('a reply can be only a file, and deleting a comment deletes its files', (t) => {
  const project = tempProject(t);
  const c = createComment(project, { item: 'app/home.html', body: 'Hi' });
  const f = saveAttachment(project, { name: 'a.png', type: 'image/png', data: PNG });
  replyComment(project, c.id, { by: 'you', files: [f] });
  assert.equal(getComment(project, c.id).thread[0].files[0].path, f.path);
  deleteComment(project, c.id);
  assert.ok(!fs.existsSync(path.join(project.root, f.path)));
});

test('files never sent with a comment go after a day', (t) => {
  const project = tempProject(t);
  const kept = saveAttachment(project, { name: 'kept.png', type: 'image/png', data: PNG });
  const lost = saveAttachment(project, { name: 'lost.png', type: 'image/png', data: PNG });
  createComment(project, { item: 'app/home.html', body: 'x', files: [kept] });
  assert.equal(sweepFiles(project), 0);
  const old = new Date(Date.now() - 2 * 86400000);
  for (const f of [kept, lost]) fs.utimesSync(path.join(project.root, f.path), old, old);
  assert.equal(sweepFiles(project), 1);
  assert.ok(fs.existsSync(path.join(project.root, kept.path)));
  assert.ok(!fs.existsSync(path.join(project.root, lost.path)));
});

test('attachments never run on the canvas origin', () => {
  assert.equal(attachmentHeaders('page.html')['content-disposition'], 'attachment');
  assert.match(attachmentHeaders('pic.svg')['content-security-policy'], /sandbox/);
  assert.equal(attachmentHeaders('shot.png')['content-disposition'], undefined);
  assert.equal(attachmentHeaders('spec.pdf')['content-security-policy'], undefined);
});

test('the canvas stores a pasted file, serves it back, and a reply carries it', async (t) => {
  const { startServer } = await import('../src/server/index.js');
  const project = tempProject(t);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  t.after(() => ctx.close());
  const f = await (await fetch(`${ctx.url}/api/comments/files?name=shot.png`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG })).json();
  assert.match(f.path, /^comments\/files\/shot-/);
  const got = await fetch(`${ctx.url}/attachment/${f.path.split('/').pop()}`);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PNG);
  assert.equal((await fetch(`${ctx.url}/attachment/..%2Ftaste.json`)).status, 404);
  const c = await (await fetch(`${ctx.url}/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: 'app/home.html', body: '', files: [f] }) })).json();
  await fetch(`${ctx.url}/api/comments`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [c.id], files: [f], refs: [{ kind: 'page', label: 'App', id: 'app' }] }) });
  const saved = getComment(project, c.id);
  assert.equal(saved.files[0].path, f.path);
  assert.deepEqual(saved.thread[0].refs, [{ kind: 'page', label: 'App', id: 'app' }]);
});

test('you can rewrite a comment or a reply; mentions follow the new text', async (t) => {
  const { editReply, updateComment } = await import('../src/core/comments.js');
  const { mergeComment } = await import('../src/core/share.js');
  const project = tempProject(t);
  const c = createComment(project, { item: 'app/home.html', body: 'Like @Home', refs: [{ kind: 'screen', label: 'Home', id: 'app/home.html' }] });
  const r = replyComment(project, c.id, { by: 'you', text: 'Also the header' }).thread[0];
  const edited = updateComment(project, c.id, { body: 'Like @Settings', refs: [{ kind: 'screen', label: 'Settings', id: 'app/settings.html' }] });
  assert.equal(edited.body, 'Like @Settings');
  assert.deepEqual(edited.refs.map((x) => x.label), ['Settings']);
  assert.ok(edited.edited);
  const after = editReply(project, c.id, r.at, { text: 'Also the @Home header', refs: [{ kind: 'screen', label: 'Home', id: 'app/home.html' }] });
  assert.equal(after.thread[0].text, 'Also the @Home header');
  assert.ok(after.thread[0].edited);
  assert.throws(() => editReply(project, c.id, 'nope', { text: 'x' }), /No reply/);
  // In a shared project the edited copy wins, with no second copy of the reply.
  const theirs = { ...c, updated: '2000-01-01', thread: [r] };
  const merged = mergeComment(theirs, getComment(project, c.id));
  assert.equal(merged.thread.length, 1);
  assert.equal(merged.thread[0].text, 'Also the @Home header');
});
