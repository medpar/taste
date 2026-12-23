import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Its own settings folder and a quick clock, set before anything reads them.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-home-'));
process.env.TASTE_HOME = HOME;
process.env.TASTE_CHECK_MS = '400';
const { differences, moves, settled } = await import('../src/core/capture.js');
const { findChrome } = await import('../src/core/chrome.js');
const { isSignIn } = await import('../src/core/signins.js');
const { siteMark } = await import('../src/server/follow.js');
const { startServer } = await import('../src/server/index.js');
const { createProxy } = await import('../src/server/proxy.js');
const { followed, hideFor } = await import('../src/server/sources.js');
const { tempProject } = await import('./helpers.js');
test.after(() => fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ok, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const v = await ok();
    if (v) return v;
  }
  assert.fail(`never happened: ${what}`);
};

/** A site on this machine: `answer(req, res)` for each request. */
async function site(t, answer) {
  const server = http.createServer(answer).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => (server.closeAllConnections(), server.close()));
  return `http://127.0.0.1:${server.address().port}`;
}

/** GET through node:http, which sends the headers fetch keeps for itself. */
const get = (url, headers = {}, method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, async (res) => {
      let body = '';
      for await (const c of res) body += c;
      resolve({ status: res.statusCode, headers: res.headers, body });
    });
    req.on('error', reject).end();
  });

test('the proxy waits for a site that takes its time, and answers only as this machine', async (t) => {
  const origin = await site(t, (req, res) => setTimeout(() => res.setHeader('content-type', 'text/html').end('<html><head></head><body>Slow</body></html>'), 150));
  const proxy = await createProxy({ origin, agentUrl: '/agent.js', head: () => '<style data-taste>.notice { display: none }</style>' });
  t.after(() => proxy.close());
  const url = `http://127.0.0.1:${proxy.port}/`;
  const page = await get(url);
  assert.equal(page.status, 200);
  assert.match(page.body, /\.notice \{ display: none \}.*agent\.js.*<\/head><body>Slow/s);
  assert.equal((await get(url, { host: `evil.example:${proxy.port}` })).status, 403);
});

test('a session goes with what pages of this machine read, and never comes out', async (t) => {
  const got = [];
  const origin = await site(t, (req, res) => (got.push(`${req.method} ${req.headers.cookie || '-'}`), res.setHeader('set-cookie', 'id=new; Secure').end('ok')));
  const proxy = await createProxy({ origin, agentUrl: '/agent.js', session: async () => 'id=mine' });
  t.after(() => proxy.close());
  const url = `http://127.0.0.1:${proxy.port}/`;
  const read = await get(url, { 'sec-fetch-site': 'same-site' });
  await get(url, { 'sec-fetch-site': 'cross-site' });
  await get(url);
  await get(url, { 'sec-fetch-site': 'same-origin' }, 'POST');
  assert.deepEqual(got, ['GET id=mine', 'GET -', 'GET -', 'POST -']);
  assert.equal(read.headers['set-cookie'], undefined);
});

test('one version of a site is told from the next by the files it loads', () => {
  const page = (js, said = '') => `<html><script src="/_next/static/${js}.js"></script><link href="/a.css?v=1" rel="stylesheet"><p>${said}</p></html>`;
  assert.equal(siteMark(page('main-1', 'Good morning')), siteMark(page('main-1', 'Good night')));
  assert.notEqual(siteMark(page('main-1')), siteMark(page('main-2')));
});

test('what moves by itself is not a change', () => {
  const one = { '': 'a', '.0': 'b', '.1': 'c', '.1.0': 'd' };
  const two = { '': 'a', '.0': 'x', '.1': 'c', '.1.0': 'd', '.1.1': 'e' };
  assert.deepEqual(differences(one, two), ['.0', '.1.1']);
  const moving = moves(one, two);
  assert.deepEqual(moving, ['.0', '.1.*']);
  assert.deepEqual(settled(['', '.0', '.1.0', '.1.1.2', '.2'], moving), ['', '.2']);
});

test('knows a sign-in address, and which sites follow by themselves', (t) => {
  for (const p of ['/sign-in', '/en/login', '/workspace/sign-in', '/auth/start', '/signin/']) assert.ok(isSignIn(p), p);
  for (const p of ['/', '/design', '/blog/signing-in-the-rain', '/authors']) assert.ok(!isSignIn(p), p);
  const project = tempProject(t, { 'taste.json': JSON.stringify({ name: 'T', sources: { site: { url: 'https://example.com', hide: ['.cookies', '#chat'] }, still: { url: 'https://still.example.com', auto: false }, dev: { url: 'http://localhost:3000' }, demo: { url: 'http://localhost:4000', auto: true } } }) });
  assert.deepEqual(['https://example.com', 'https://still.example.com', 'http://localhost:3000', 'http://localhost:4000', 'https://other.example.com'].map((o) => followed(project, o)), [true, false, false, true, true]);
  assert.equal(hideFor(project, 'https://example.com'), '.cookies, #chat { display: none !important }');
  assert.equal(hideFor(project, 'http://localhost:3000'), '');
});

test('a deploy reaches the canvas by itself', { skip: !findChrome() && 'needs Chrome' }, async (t) => {
  let version = 1;
  let locked = false;
  const origin = await site(t, (req, res) => {
    if (/\.js/.test(req.url)) return res.setHeader('content-type', 'text/javascript').end('');
    if (locked && req.url === '/account') return res.writeHead(302, { location: '/sign-in' }).end();
    // The clock is never twice the same; the headline changes with a deploy.
    res.setHeader('content-type', 'text/html').end(`<html><head><script src="/app-${version}.js"></script></head><body><h1>${req.url === '/about' ? 'About' : `Version ${version}`}</h1><p>${Math.random()}</p></body></html>`);
  });
  const live = (p) => JSON.stringify({ source: 'site', path: p });
  const project = tempProject(t, {
    'taste.json': JSON.stringify({ name: 'T', sources: { site: { url: origin, auto: true } } }),
    'pages/live/01-home.live.json': live('/'),
    'pages/live/02-about.live.json': live('/about'),
    'pages/live/03-account.live.json': live('/account'),
  });
  const ctx = await startServer({ project, port: 0, quiet: true });
  t.after(() => ctx.close());
  const state = async () => (await (await fetch(`${ctx.url}/api/state`)).json());
  const items = async () => Object.fromEntries((await state()).pages.find((p) => p.slug === 'live').items.map((i) => [i.title.toLowerCase(), i]));
  const saved = () => JSON.parse(fs.readFileSync(path.join(project.root, '.cache/sync.json'), 'utf8'));
  const shot = (n) => fs.statSync(path.join(project.root, `.cache/shots/live/${n}.live.json.webp`)).mtimeMs;

  // Nobody looks: nothing is asked of the site.
  await sleep(1000);
  assert.equal((await state()).live.checkedAt, null);

  // A canvas opens, and listens.
  const events = [];
  const stop = new AbortController();
  t.after(() => stop.abort());
  const stream = await fetch(`${ctx.url}/api/events`, { signal: stop.signal });
  (async () => {
    let text = '';
    for await (const c of stream.body) {
      text += Buffer.from(c).toString();
      const parts = text.split('\n\n');
      text = parts.pop();
      for (const p of parts) if (p.startsWith('data: ')) events.push(JSON.parse(p.slice(6)));
    }
  })().catch(() => {});
  await until('the first captures', async () => (await state()).live.checkedAt);
  assert.ok(shot('01-home') && shot('02-about') && shot('03-account'));
  assert.equal((await items()).home.changed, undefined);

  // The first deploy is where the page's own movement is learnt: only the headline counts.
  locked = true;
  const before = shot('01-home');
  const account = shot('03-account');
  version = 2;
  await until('the new version', async () => (await items()).home.changed);
  await until('the end of the run', async () => !(await state()).live.syncing && saved()['live/03-account.live.json'].signIn);
  assert.ok(shot('01-home') > before);
  const now = await items();
  assert.equal(now.about.changed, undefined, 'a page that only moves has not changed');
  // The app asks who you are now: the last picture of the screen stays, and the canvas says so.
  assert.equal(now.account.signIn, true);
  assert.equal(shot('03-account'), account);
  const told = events.filter((e) => e.type === 'change' && e.frames).flatMap((e) => e.frames);
  assert.ok(told.includes('live/01-home.live.json'), 'the frame on show loads again');
  assert.ok(!told.includes('live/02-about.live.json'));
});

test('signing in from the canvas brings the screens behind it', { skip: (!findChrome() || process.platform === 'win32') && 'needs Chrome' }, async (t) => {
  // The window stays out of sight here, and the person in it signs in as soon as it opens.
  const hidden = path.join(HOME, 'chrome.sh');
  fs.writeFileSync(hidden, `#!/bin/sh\nexec "${findChrome()}" --headless=new "$@"\n`, { mode: 0o755 });
  process.env.TASTE_CHROME = hidden;
  t.after(() => delete process.env.TASTE_CHROME);
  let person = false;
  const origin = await site(t, (req, res) => {
    const known = /id=me/.test(req.headers.cookie || '');
    if (req.url === '/account' && !known && !person) return res.writeHead(302, { location: '/sign-in' }).end();
    res.setHeader('content-type', 'text/html');
    if (!person || req.url !== '/account') return res.end(`<html><head></head><body><h1>${known ? 'Your account' : 'Sign in'}</h1></body></html>`);
    person = false;
    res.setHeader('set-cookie', 'id=me; Max-Age=3600; HttpOnly; Path=/');
    res.end('<html><body>Welcome<script>setTimeout(() => close(), 600)</script></body></html>');
  });
  const project = tempProject(t, {
    'taste.json': JSON.stringify({ name: 'T', sources: { site: { url: origin } } }),
    'pages/live/account.live.json': JSON.stringify({ source: 'site', path: '/account' }),
  });
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true });
  t.after(() => ctx.close());
  const post = async (route, body) => (await fetch(`${ctx.url}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ctx.url }, body: JSON.stringify(body) })).json();
  assert.equal((await post('/api/sync', {})).results[0].status, 'sign-in');
  const frame = async () => {
    const src = (await (await fetch(`${ctx.url}/api/state`)).json()).pages.find((p) => p.slug === 'live').items[0].src;
    return (await get(src, { 'sec-fetch-site': 'same-site', accept: 'text/html' })).body;
  };
  assert.doesNotMatch(await frame(), /Your account/);
  person = true;
  const { results } = await post('/api/signin', { id: 'live/account.live.json' });
  assert.deepEqual(results.map((r) => r.status), ['new']);
  // The frame on the canvas is signed in too, though its page never sees the session.
  assert.match(await frame(), /Your account/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(HOME, 'signins.json'), 'utf8'))[origin].slice(0, 2), '20');
  assert.doesNotMatch(fs.readFileSync(path.join(HOME, 'signins.json'), 'utf8'), /id=me/);
});
