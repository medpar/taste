import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { accessEmail, teamDomain } from '../cloud/src/access.js';

// The account file goes to TASTE_HOME, set before Taste loads.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-account-test-'));
process.env.TASTE_HOME = scratch;
test.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
const account = await import('../src/core/account.js');

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const env = { ACCESS_TEAM: 'acme', ACCESS_AUD: 'aud-1' };
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
const certs = async () => new Response(JSON.stringify({ keys: [jwk] }));

async function jwt(claims, kid = 'k1') {
  const now = Math.floor(Date.now() / 1000);
  const body = { aud: ['aud-1'], iss: 'https://acme.cloudflareaccess.com', email: 'Ana@Example.com', iat: now, exp: now + 600, ...claims };
  const signing = `${b64({ alg: 'RS256', kid })}.${b64(body)}`;
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(signing))).toString('base64url');
  return `${signing}.${sig}`;
}

test('an Access token is taken only when Cloudflare signed it for this application', async () => {
  assert.equal(teamDomain('acme'), 'acme.cloudflareaccess.com');
  assert.equal(teamDomain('https://acme.cloudflareaccess.com/'), 'acme.cloudflareaccess.com');
  assert.equal(await accessEmail(await jwt({}), env, certs), 'ana@example.com');
  assert.equal(await accessEmail(await jwt({ aud: ['another-app'] }), env, certs), null);
  assert.equal(await accessEmail(await jwt({ iss: 'https://evil.cloudflareaccess.com' }), env, certs), null);
  assert.equal(await accessEmail(await jwt({ exp: Math.floor(Date.now() / 1000) - 5 }), env, certs), null);
  assert.equal(await accessEmail(await jwt({}, 'unknown'), env, certs), null);
  // A token changed after signing, and one with no signature.
  const [h, , s] = (await jwt({})).split('.');
  assert.equal(await accessEmail(`${h}.${b64({ aud: ['aud-1'], iss: 'https://acme.cloudflareaccess.com', email: 'eve@example.com', exp: 9e9 })}.${s}`, env, certs), null);
  assert.equal(await accessEmail(`${h}.${b64({ email: 'eve@example.com' })}.`, env, certs), null);
  // Not set up: no token is good.
  assert.equal(await accessEmail(await jwt({}), {}, certs), null);
});

test('signing in keeps a session only for a sign-in started here, in a file only you can read', async (t) => {
  const server = http.createServer((req, res) => {
    const ok = req.headers.authorization === `Bearer ${'a'.repeat(40)}`;
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(ok ? { id: 'u1', email: 'ana@example.com', name: 'Ana', color: '#0090ff', pic: '/a/u1?v=1' } : { error: 'no' }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const relay = `http://127.0.0.1:${server.address().port}`;

  assert.equal(account.readAccount(), null);
  assert.throws(() => account.loginUrl('not a url', 'http://127.0.0.1:1/done'), /not the address/);
  const url = new URL(account.loginUrl(relay + '/', 'http://127.0.0.1:1/done'));
  assert.equal(url.origin + url.pathname, `${relay}/auth`);
  assert.equal(url.searchParams.get('to'), 'http://127.0.0.1:1/done');
  const state = url.searchParams.get('state');

  await assert.rejects(account.finishLogin('someone-elses-state', 'a'.repeat(40)), /not started here/);
  const me = await account.finishLogin(state, 'a'.repeat(40));
  assert.deepEqual(me, { relay, email: 'ana@example.com', name: 'Ana', color: '#0090ff', pic: `${relay}/a/u1?v=1`, owner: false, copies: false });
  // Cloud copies: off on a relay that does not say you own it, until you turn them on.
  assert.equal(account.copiesOn(), false);
  assert.equal(account.setCopies(true).copies, true);
  assert.equal(account.copiesOn(), true);
  account.setCopies(false);
  assert.equal(fs.statSync(path.join(scratch, 'account.json')).mode & 0o777, 0o600);
  // A state works once.
  await assert.rejects(account.finishLogin(state, 'a'.repeat(40)), /not started here/);
  // What a page sees has no session in it.
  assert.ok(!JSON.stringify(account.publicAccount()).includes('a'.repeat(40)));
  await account.signOut();
  assert.equal(account.readAccount(), null);
});
