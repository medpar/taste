import http from 'node:http';
import { copiesOn, finishLogin, loginUrl, publicAccount, readAccount, refreshAccount, setCopies, signOut } from '../core/account.js';
import { ensureSync, stopSync, syncState } from '../server/background.js';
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
    ensureSync();
    return `Signed in as ${me.name} <${me.email}>.`;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

/**
 * `taste copies`: the private cloud copy Taste keeps of every project. With no
 * flag it says how each one is doing, and starts the background sync if it
 * is not running. `--run` is that background sync itself, in the foreground.
 */
export async function copies(flags) {
  if (flags.run) return (await import('../server/sync.js')).runSync({ quiet: !!flags.quiet });
  if (flags.on || flags.off) {
    setCopies(!!flags.on);
    if (flags.on) return ensureSync() || syncState() ? 'Cloud copies on: every project syncs to your relay.' : 'Cloud copies on.';
    stopSync();
    const { dropCopies } = await import('../server/sync.js');
    await dropCopies();
    return 'Cloud copies off: the private copies were deleted from your relay. Shared projects stay shared.';
  }
  if (flags.stop) return stopSync() ? 'Stopped. It starts again with Taste.' : 'The background sync is not running.';
  let a = readAccount();
  if (!a) return 'Not signed in. Run taste account --sign-in, then taste copies --on.';
  // Signed in before Taste asked the relay whether it is yours.
  if (a.owner === undefined) a = (await refreshAccount().catch(() => null), readAccount());
  if (!copiesOn(a)) return `Cloud copies are off. Run taste copies --on to keep every project on ${a.relay}.`;
  const state = syncState();
  if (!state) return ensureSync() ? `Started: every project syncs to ${a.relay}. Run taste copies again to see how each is doing.` : 'Could not start the background sync.';
  const rows = Object.entries(state.projects).map(([repo, p]) => `${(p.status || 'off').padEnd(8)} ${p.name || repo}${p.error ? `  (${p.error})` : ''}`);
  return [`Background sync running (pid ${state.pid}), to ${a.relay}.`, ...(rows.length ? rows : ['No project is waiting on it: open canvases keep their own.'])].join('\n');
}
