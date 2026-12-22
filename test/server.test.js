import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../src/core/chrome.js';
import { startServer } from '../src/server/index.js';
import { tempProject } from './helpers.js';

test('serves the state, a line-marked frame and takes a comment', async (t) => {
  const project = tempProject(t);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  t.after(() => ctx.close());
  const state = await (await fetch(`${ctx.url}/api/state`)).json();
  // Drafts load from another port, so a script in one cannot call the canvas.
  const drafts = `http://127.0.0.1:${ctx.draftsPort}`;
  assert.notEqual(ctx.draftsPort, ctx.port);
  assert.equal(state.pages[0].items[0].src, `${drafts}/frame/app/home.html`);
  assert.equal((await fetch(`${drafts}/api/state`)).status, 403);
  assert.equal((await fetch(`${ctx.url}/frame/app/home.html`, { redirect: 'manual' })).headers.get('location'), `${drafts}/frame/app/home.html`);
  assert.equal((await fetch(`${drafts}/`, { redirect: 'manual' })).headers.get('location'), `${ctx.url}/`);
  assert.equal((await fetch(`${ctx.url}/file/app/home.html`)).headers.get('content-security-policy'), 'sandbox');
  // The canvas opens in a canvas or the dashboard, never in a draft or in a page that hides what it is.
  const ancestors = async (referer) => (await fetch(`${ctx.url}/`, { headers: referer ? { referer } : {} })).headers.get('content-security-policy');
  assert.equal(await ancestors(`${ctx.url}/split`), 'frame-ancestors http://127.0.0.1:*');
  assert.equal(await ancestors(`${drafts}/`), "frame-ancestors 'none'");
  assert.equal(await ancestors(), "frame-ancestors 'none'");

  const frame = await (await fetch(`${ctx.url}/frame/app/home.html`)).text();
  assert.match(frame, /<button[^>]*data-tl="4:\d+"/);
  assert.match(frame, /tokens\.css/);

  const post = (origin) => fetch(`${ctx.url}/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ item: 'app/home.html', anchor: { tag: 'h1', text: 'Welcome', line: 3 }, body: 'Shorter' }) });
  assert.equal((await post(ctx.url)).status, 200);
  // Another site open in the browser must not be able to write to the canvas.
  assert.equal((await post('https://example.com')).status, 403);
  assert.equal((await post('null')).status, 403);
  assert.equal((await post(drafts)).status, 403);
  assert.equal((await fetch(`${ctx.url}/repo/taste/taste.json`)).status, 404);
  assert.equal((await fetch(`${ctx.url}/%E0%A4%A`)).status, 400);

  // Cached tokens.css and HTML frames return 304 and invalidate on write.
  const tok1 = await fetch(`${ctx.url}/tokens.css`);
  assert.equal(tok1.status, 200);
  const tokEtag = tok1.headers.get('etag');
  assert.ok(tokEtag);
  assert.equal((await fetch(`${ctx.url}/tokens.css`, { headers: { 'if-none-match': tokEtag } })).status, 304);

  const f1 = await fetch(`${ctx.url}/frame/app/home.html`);
  assert.equal(f1.status, 200);
  const fEtag = f1.headers.get('etag');
  assert.ok(fEtag);
  assert.equal((await fetch(`${ctx.url}/frame/app/home.html`, { headers: { 'if-none-match': fEtag } })).status, 304);
  const screenFile = path.join(project.root, 'pages/app/home.html');
  fs.writeFileSync(screenFile, fs.readFileSync(screenFile, 'utf8') + '\n<p>Fresh</p>\n');
  const f2 = await fetch(`${ctx.url}/frame/app/home.html`, { headers: { 'if-none-match': fEtag } });
  assert.equal(f2.status, 200);
  assert.match(await f2.text(), /Fresh/);
});

test('a follow-up from a person reopens a comment, an agent reply does not', async (t) => {
  const project = tempProject(t);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  t.after(() => ctx.close());
  const send = async (method, body) => (await fetch(`${ctx.url}/api/comments`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const c = await send('POST', { item: 'app/home.html', body: 'Shorter' });
  for (const status of ['addressed', 'closed']) {
    await send('PATCH', { ids: [c.id], status });
    const [agent] = await send('PATCH', { ids: [c.id], reply: 'Done', by: 'agent' });
    assert.equal(agent.status, status);
    const [you] = await send('PATCH', { ids: [c.id], reply: 'Still wrong' });
    assert.equal(you.status, 'open');
  }
});

test('speaks MCP over stdio', async (t) => {
  const project = tempProject(t);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../bin/taste.js', import.meta.url)), 'mcp', '--project', project.repo], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const lines = [];
  let buffer = '';
  const next = () =>
    new Promise((resolve) => {
      const check = () => (lines.length ? resolve(JSON.parse(lines.shift())) : setTimeout(check, 10));
      check();
    });
  child.stdout.on('data', (d) => {
    buffer += d;
    const parts = buffer.split('\n');
    buffer = parts.pop();
    lines.push(...parts.filter(Boolean));
  });
  const send = (msg) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } });
  assert.equal((await next()).result.serverInfo.name, 'taste');
  send({ id: 2, method: 'tools/list' });
  const { tools } = (await next()).result;
  for (const name of ['taste_tree', 'taste_styles', 'taste_update_styles', 'taste_write', 'taste_move', 'taste_finish', 'taste_export', 'taste_set_tokens', 'taste_update_props']) assert.ok(tools.some((x) => x.name === name), name);
  assert.ok(JSON.stringify(tools).length < 30000, 'tool definitions stay cheap to load');
  send({ id: 3, method: 'tools/call', params: { name: 'taste_status', arguments: {} } });
  assert.match((await next()).result.content[0].text, /app\/home\.html/);
});

test('a canvas started for a window lists itself, then leaves once no window shows it', async (t) => {
  const project = tempProject(t);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 })); // Chrome may still be putting its profile away
  const child = spawn(process.execPath, [fileURLToPath(new URL('../bin/taste.js', import.meta.url)), 'serve', '--project', project.repo, '--port', '0', '--exit-when-idle'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, TASTE_HOME: home, TASTE_IDLE_MS: '400' },
  });
  t.after(() => child.kill());
  const url = await new Promise((resolve) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/TASTE_URL (\S+)/);
      if (m) resolve(m[1]);
    });
  });
  const listed = JSON.parse(fs.readFileSync(path.join(home, 'servers.json'), 'utf8'));
  assert.equal(`http://127.0.0.1:${listed[project.root].port}`, url);

  // A connected canvas keeps it up well past the idle time.
  const events = new AbortController();
  const stream = await fetch(`${url}/api/events`, { signal: events.signal });
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal((await (await fetch(`${url}/api/ping`)).json()).ok, true);

  events.abort();
  await stream.body?.cancel().catch(() => {});
  const code = await new Promise((resolve) => child.on('exit', resolve));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'servers.json'), 'utf8')), {});
});

test('a process that is force-quit takes its Chrome along', { skip: !findChrome() && 'no Chrome here' }, async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 }));
  const chrome = new URL('../src/core/chrome.js', import.meta.url).href;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const b = await (await import(${JSON.stringify(chrome)})).launch(); console.log(b.process.pid); setInterval(() => {}, 1000);`], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, TASTE_HOME: home },
  });
  const pid = await new Promise((resolve) => child.stdout.once('data', (d) => resolve(+d)));
  child.kill('SIGKILL');
  const alive = () => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 150 && alive(); i++) await new Promise((r) => setTimeout(r, 200));
  const left = alive();
  if (left) process.kill(pid, 'SIGKILL');
  assert.equal(left, false);
});

test('resizing a note or an image never takes a screenshot of it', async (t) => {
  const project = tempProject(t);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  t.after(() => ctx.close());
  const asked = [];
  ctx.shooter.request = (id) => asked.push(id);
  const send = (method, url, body) => fetch(`${ctx.url}${url}`, { method, headers: { 'content-type': 'application/json', origin: ctx.url }, body: JSON.stringify(body) });
  const { id } = await (await send('POST', '/api/items', { kind: 'note', page: 'app', text: 'Hi', box: { x: 0, y: -300, w: 260, h: 200 } })).json();
  const note = id.split('/')[1];
  assert.equal((await send('PUT', '/api/layout', { page: 'app', patch: { [note]: { w: 224 }, 'ref.png': { w: 300 }, 'home.html': { w: 1024 } } })).status, 200);
  assert.deepEqual(asked, ['app/home.html']);
});
