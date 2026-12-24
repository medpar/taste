import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { bodyOf } from '../cloud/src/body.js';
import { Brief, foreign, limitersOf, network } from '../cloud/src/guard.js';
import { readFileSync, rmSync, writeFileSync } from '../cloud/src/memfs.js';
import { screensKey, setAccess } from '../cloud/src/members.js';
import { Meter, Pace } from '../cloud/src/meter.js';
import { Peers } from '../cloud/src/peers.js';
import { forScreens } from '../cloud/src/roles.js';
import { Store, sha1 } from '../cloud/src/store.js';
import { leftovers } from '../src/server/uploads.js';
import { tempProject } from './helpers.js';

const { DatabaseSync } = await import('node:sqlite').catch(() => ({}));
const needsSqlite = { skip: DatabaseSync ? false : 'this Node has no node:sqlite' };

/** A Durable Object's storage over Node's SQLite; `asked` counts the statements that touch each table. */
function storage() {
  let db = new DatabaseSync(':memory:');
  const asked = [];
  return {
    asked,
    sql: {
      exec(q, ...args) {
        asked.push(q);
        if (/^\s*CREATE/.test(q)) return db.exec(q), { toArray: () => [], rowsRead: 0, rowsWritten: 0 };
        const rows = db.prepare(q).all(...args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a)));
        return { toArray: () => rows, rowsRead: rows.length, rowsWritten: 0 };
      },
    },
    transactionSync: (fn) => fn(),
    deleteAll: async () => void (db = new DatabaseSync(':memory:')),
  };
}
let rooms = 0;
const room = () => `/rooms/t${++rooms}/repo`;
const settled = () => new Promise((r) => setImmediate(r));

test('a room that wakes reads its index, not a row for each file', needsSqlite, async () => {
  const disk = storage();
  const repo = room();
  const a = new Store(disk, repo, { version: 'v1' });
  a.create();
  a.open();
  for (let i = 0; i < 200; i++) writeFileSync(`${repo}/taste/pages/p/s${i}.html`, `<h1>${i}</h1>`);
  writeFileSync(`${repo}/public/big.bin`, Buffer.alloc((2 << 20) + 5, 7));
  await settled();

  const b = new Store(disk, repo, { version: 'v1' });
  disk.asked.length = 0;
  assert.equal(b.meta('keys'), null);
  assert.ok(!disk.asked.some((q) => /files|blobs/.test(q)), 'waking up reads no file');
  b.open();
  assert.ok(!disk.asked.some((q) => /FROM files/.test(q)), 'the index stands in for the files');
  assert.equal(b.index.size, 201);
  assert.equal(b.sha(`${repo}/taste/pages/p/s7.html`), sha1(Buffer.from('<h1>7</h1>')));
  assert.equal(readFileSync(`${repo}/public/big.bin`).length, (2 << 20) + 5);
  // A shorter file leaves no old rows behind it.
  writeFileSync(`${repo}/public/big.bin`, 'small');
  await settled();
  new Store(disk, repo).open();
  assert.equal(readFileSync(`${repo}/public/big.bin`, 'utf8'), 'small');
});

test('the index is never older than the files, whoever wrote them', needsSqlite, async () => {
  const disk = storage();
  const repo = room();
  const a = new Store(disk, repo);
  a.create();
  a.open();
  writeFileSync(`${repo}/taste/a.txt`, 'one');
  writeFileSync(`${repo}/taste/b.txt`, 'two');
  await settled();
  // An older version of the relay, after a rollback, knows nothing of the index.
  disk.sql.exec("INSERT OR REPLACE INTO files (path, size, mtime, sha) VALUES ('taste/a.txt', 5, 1, 'other')");
  disk.sql.exec("DELETE FROM files WHERE path = 'taste/b.txt'");
  const b = new Store(disk, repo);
  b.open();
  assert.deepEqual([...b.index].map(([rel, f]) => [rel, f.sha]), [['taste/a.txt', 'other']]);
});

test('what is made from the files is made once for each change and deployment', needsSqlite, async () => {
  const disk = storage();
  const repo = room();
  let made = 0;
  const wake = (version = 'v1') => {
    const s = new Store(disk, repo, { version });
    s.create();
    s.open();
    return s;
  };
  const make = () => `{"n":${++made}}`;
  const a = wake();
  writeFileSync(`${repo}/taste/a.html`, 'a');
  await settled();
  assert.equal(a.keep('state', make).text, '{"n":1}');
  assert.equal(wake().keep('state', make).text, '{"n":1}', 'a room that slept still has it');
  assert.equal(wake('v2').keep('state', make).text, '{"n":2}', 'a new deployment may word it otherwise');
  const c = wake('v2');
  rmSync(`${repo}/taste/a.html`);
  await settled();
  assert.equal(c.keep('state', make).text, '{"n":3}');
});

test('a cold room finds its small files packed, and a changed one fresh', needsSqlite, async () => {
  const disk = storage();
  const repo = room();
  const a = new Store(disk, repo, { version: 'v1' });
  a.create();
  a.open();
  for (let i = 0; i < 100; i++) writeFileSync(`${repo}/taste/pages/p/s${i}.html`, `<h1>${i}</h1>`);
  a.keep('state', () => '{}');
  writeFileSync(`${repo}/taste/pages/p/s5.html`, 'changed');
  await settled();
  const b = new Store(disk, repo, { version: 'v1' });
  b.open();
  disk.asked.length = 0;
  for (let i = 0; i < 100; i++) assert.equal(readFileSync(`${repo}/taste/pages/p/s${i}.html`, 'utf8'), i === 5 ? 'changed' : `<h1>${i}</h1>`);
  assert.equal(disk.asked.filter((q) => /FROM chunks/.test(q)).length, 1);
});

test('a link nobody made leaves nothing behind, and a deleted room neither', needsSqlite, async () => {
  const disk = storage();
  const none = new Store(disk, room());
  assert.equal(none.meta('keys'), null);
  none.open();
  assert.equal(none.index.size, 0);
  assert.ok(!disk.asked.some((q) => /CREATE|INSERT/.test(q)));

  const repo = room();
  const s = new Store(disk, repo);
  s.create();
  s.open();
  s.setMeta('keys', { edit: 'x' });
  writeFileSync(`${repo}/taste/a.txt`, 'a');
  await settled();
  await s.destroy();
  const again = new Store(disk, repo);
  again.open();
  assert.deepEqual([again.meta('keys'), again.index.size], [null, 0]);
});

test('a day has a limit, kept while the room sleeps, and the next day starts over', () => {
  let now = Date.UTC(2026, 0, 5, 23, 0);
  let kept = null;
  let saves = 0;
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const wake = () => new Meter({ load: () => kept && JSON.parse(kept), save: (s) => ((kept = JSON.stringify(s)), saves++), limits: { requests: 1000, read: 1e6, written: 1e4 }, now: () => now, random });
  const a = wake();
  for (let i = 0; i < 500; i++) a.add({ requests: 1 });
  assert.ok(!a.over && saves < 80, 'it is not stored at every request');
  const b = wake();
  b.add({ messages: 14_000 });
  assert.ok(b.over && wake().over, 'twenty messages count as one request');
  assert.equal(b.wait, 3600);
  now += 3600e3;
  assert.ok(!b.over && !wake().over);
  b.add({ written: 1e4 });
  assert.ok(b.over);
});

test('coming back for a little, over and over, counts as much as staying', () => {
  let kept = null;
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const wake = () => new Meter({ load: () => kept && JSON.parse(kept), save: (s) => (kept = JSON.stringify(s)), limits: { requests: 30_000, read: 1e6, written: 20_000 }, now: () => 0, random });
  let wakes = 0;
  for (; wakes < 10_000 && !wake().over; wakes++) wake().add({ requests: 2, written: 10 });
  assert.ok(wakes > 1400 && wakes < 2600, `stopped after ${wakes} visits of 10 rows, for 20,000`);
});

test('a socket may talk fast for a moment, not forever', () => {
  let now = 0;
  const p = new Pace(10, 20, () => now);
  assert.equal(Array.from({ length: 30 }, () => p.take()).filter(Boolean).length, 20);
  now += 1000;
  assert.equal(Array.from({ length: 30 }, () => p.take()).filter(Boolean).length, 10);
});

test('a person who floods a room is let go; the owner’s Taste is not counted', () => {
  const sockets = [];
  const sock = (me) => ({ me, closed: null, deserializeAttachment: () => me, serializeAttachment() {}, send() {}, close(code) { this.closed = code; } });
  const meter = { n: 0, over: false, add({ messages }) { this.n += messages; } };
  const peers = new Peers({ getWebSockets: () => sockets }, { meter, fromOwner: () => ({}) });
  const guest = sock({ id: 'a', role: 'edit', name: 'Ana' });
  const own = sock({ id: 'o', role: 'owner', name: 'Mario' });
  sockets.push(guest, own);
  for (let i = 0; i < 400; i++) peers.message(own, '{"t":"gone"}');
  assert.deepEqual([own.closed, meter.n], [null, 0]);
  for (let i = 0; i < 400; i++) peers.message(guest, '{"t":"gone"}');
  assert.equal(guest.closed, 4008);
  const other = sock({ id: 'b', role: 'comment', name: 'Leo' });
  sockets.push(other);
  peers.message(other, 'null'); // not a message, and no harm
  meter.over = true;
  peers.message(other, '{"t":"gone"}');
  assert.deepEqual([other.closed, own.closed], [4009, null]);
});

test('the room says which agents work to who comes later, and forgets them with their computer', () => {
  const sock = (kept) => ({ kept, sent: [], deserializeAttachment: () => kept, serializeAttachment(v) { kept = v; }, send(l) { this.sent.push(JSON.parse(l)); }, close() {} });
  const host = sock({ id: 'h', role: 'owner', host: true });
  const other = sock({ id: 'i', role: 'owner', host: true });
  const ana = sock({ id: 'a', role: 'comment', name: 'Ana' });
  let hosts = [host, other];
  const peers = new Peers({ getWebSockets: (tag) => (tag === 'host' ? hosts : [ana]) }, { taste: null });
  assert.equal(peers.agent(), null);
  const says = (ws, id) => peers.message(ws, JSON.stringify({ t: 'event', evt: { type: 'agent', agent: { listening: 0, sessions: [{ id }] } } }));
  says(host, 's1');
  says(other, 's2');
  assert.deepEqual(ana.sent.at(-1).agent.sessions.map((s) => s.id), ['s1', 's2']);
  // A room that slept has only what its sockets keep.
  assert.deepEqual(new Peers({ getWebSockets: (tag) => (tag === 'host' ? hosts : [ana]) }, { taste: null }).agent().sessions.length, 2);
  peers.closed(other);
  hosts = [host];
  assert.deepEqual(ana.sent.find((m, i) => i > 1 && m.type === 'agent').agent.sessions.map((s) => s.id), ['s1']);
  // From a person it is nothing.
  peers.room.meter = { add() {}, over: false };
  says(ana, 'x');
  assert.deepEqual(peers.agent().sessions.map((s) => s.id), ['s1']);
});

test('an address is counted as one however many IPv6 it has', () => {
  assert.equal(network('203.0.113.9'), '203.0.113.9');
  assert.equal(network('2001:db8:1:2:aaaa::1'), network('2001:0db8:0001:0002::ffff'));
  assert.notEqual(network('2001:db8:1:2::1'), network('2001:db8:1:3::1'));
  assert.equal(network('::1'), '0:0:0:0::/64');
  let now = 0;
  const b = new Brief(() => now);
  b.set('k', 1, 60);
  assert.equal(b.get('k'), 1);
  now = 61e3;
  assert.equal(b.get('k'), undefined);
});

test('another site changes nothing and joins nothing; Taste and its canvas do', () => {
  const req = (method, origin) => ({ method, headers: new Headers(origin ? { origin } : {}) });
  const api = new URL('https://taste.test/s/x/api/comments');
  const ws = new URL('https://taste.test/s/x/ws');
  assert.equal(foreign(req('POST', 'https://evil.test'), api), true);
  assert.equal(foreign(req('POST', 'null'), api), true);
  assert.equal(foreign(req('POST', 'https://taste.test'), api), false);
  assert.equal(foreign(req('POST'), api), false);
  assert.equal(foreign(req('GET', 'https://evil.test'), ws), true);
  assert.equal(foreign(req('GET', 'http://127.0.0.1:4600'), ws), false);
  assert.deepEqual(limitersOf(req('GET'), ws), ['LIMIT_SOCKET', 'LIMIT_ALL']);
  assert.deepEqual(limitersOf(req('POST'), api), ['LIMIT_WRITE', 'LIMIT_ALL']);
  assert.deepEqual(limitersOf(req('PUT'), new URL('https://taste.test/s/x/sync/file')), ['LIMIT_ALL']);
});

test('the screens’ address serves screens and their files, and its key turns when someone is removed', async () => {
  for (const p of ['/frame/a/b.html', '/repo/a.css', '/tokens.css', '/vendor/react.js', '/logo.svg']) assert.ok(forScreens(p), p);
  for (const p of ['/', '/api/state', '/sync/manifest', '/ws', '/attachment/a.pdf', '/play']) assert.ok(!forScreens(p), p);
  const meta = { about: {}, access: { mode: 'invited', members: { 'a@x.com': 'edit', 'b@x.com': 'edit' } } };
  const r = { meta: (k) => meta[k], setMeta: (k, v) => (meta[k] = v), env: { ACCOUNTS: { idFromName: () => 'a', get: () => ({ names: async () => ({}) }) } }, peers: { broadcast() {} } };
  const key = screensKey(r);
  assert.match(key, /^[A-Za-z0-9]{24}$/);
  await setAccess(r, { add: [{ email: 'c@x.com', role: 'comment' }] });
  assert.equal(screensKey(r), key);
  await setAccess(r, { remove: ['a@x.com'] });
  assert.notEqual(screensKey(r), key);
});

test('a body is read only up to its limit, whatever its headers say', async () => {
  const req = (n) => new Request('https://taste.test/', { method: 'POST', duplex: 'half', body: new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array(n)), c.close()) }) });
  assert.equal((await bodyOf(req(100), 100)).length, 100);
  await assert.rejects(bodyOf(req(101), 100), { status: 413 });
});

test('the cloud copy lets go of what screens that are gone left there', (t) => {
  const project = tempProject(t, { 'pages/app/a.jsx': 'export default () => null;\n', '.cache/shots/app/kept.webp': 'x' });
  assert.ok(fs.existsSync(path.join(project.root, 'pages/app/a.jsx')));
  const held = ['taste/.cache/cloud/frame/app/a.jsx', 'taste/.cache/cloud/frame-js/app/a.jsx.js', 'taste/.cache/cloud/vendor/react.js', 'public/logo.svg', 'taste/.cache/shots/app/kept.webp'];
  const gone = ['taste/.cache/cloud/frame/app/old.jsx', 'taste/.cache/cloud/frame-js/app/old.jsx.js', 'taste/.cache/shots/app/old.jsx.webp'];
  assert.deepEqual(leftovers(project, Object.fromEntries([...held, ...gone].map((p) => [p, 'x']))), gone);
});
