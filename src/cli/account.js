import http from 'node:http';
import { finishLogin, loginUrl, publicAccount, readAccount, signOut } from '../core/account.js';
import { readCloud } from '../core/share.js';
import { TasteError } from '../core/util.js';
import { openUrl } from './serve.js';

/**
 * `taste account`: who you are signed in as, and signing in or out from the
 * command line. Signing in opens the relay in your browser and waits here,
 * on a port of this machine, for it to come back with the session.
 */
export async function account(flags) {
  if (flags['sign-out']) {
    await signOut();
    return 'Signed out.';
  }
  if (!flags['sign-in']) {
    const a = publicAccount();
    return a ? `${a.name} <${a.email}>\nrelay  ${a.relay}` : 'Not signed in. Run taste account --sign-in [--relay <address>].';
  }
  const relay = typeof flags.relay === 'string' ? flags.relay : readAccount()?.relay || readCloud().relay;
  if (!relay) throw new TasteError('Which relay? Run taste account --sign-in --relay https://taste-cloud.<you>.workers.dev');
  let done;
  const result = new Promise((resolve, reject) => (done = { resolve, reject }));
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname !== '/done') return res.writeHead(404).end();
    try {
      const me = await finishLogin(url.searchParams.get('state'), url.searchParams.get('token'));
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(`Signed in to Taste as ${me.email}. You can close this tab.`);
      done.resolve(me);
    } catch (e) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(e.message);
      done.reject(e);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = loginUrl(relay, `http://127.0.0.1:${server.address().port}/done`);
  console.log(`Sign in in your browser: enter your email, then the code it receives.\n${url}`);
  openUrl(url);
  const timer = setTimeout(() => done.reject(new TasteError('Nobody signed in within 15 minutes. Run it again.')), 15 * 60e3);
  try {
    const me = await result;
    return `Signed in as ${me.name} <${me.email}>.`;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}
