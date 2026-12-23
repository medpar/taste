import { accessReady } from './access.js';
import { accounts, userOf } from './auth.js';
import { dashboard, gate } from './home-page.js';

/**
 * The relay's front page, Taste's dashboard in a browser. Signed in, it lists
 * your projects (the private copy of every project your Taste keeps here, and
 * the ones you shared) and the projects others shared with you, each with its
 * cover and size, as each room tells. Signed out, it offers to sign in.
 */

const html = (body, nonce) =>
  new Response(body, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'same-origin',
      'x-robots-tag': 'noindex',
      'content-security-policy': `script-src 'nonce-${nonce}'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
      // Nor keeps a hold on it whoever opened it, where the browser knows how.
      'cross-origin-opener-policy': 'noopener-allow-popups',
    },
  });

/** What a room says about itself; a room that does not answer in time is listed without it. */
async function summary(env, room) {
  const late = new Promise((done) => setTimeout(() => done(null), 2500));
  const said = env.ROOMS.get(env.ROOMS.idFromName(room)).summary().catch(() => null);
  return (await Promise.race([said, late])) || { ready: true };
}

/** The most recently edited first, as Taste lists its recents; projects on their way last. */
const order = (a, b) => (b.ready - a.ready) || String(b.edited || '').localeCompare(String(a.edited || '')) || String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });

/**
 * This page names every project of whoever is signed in, with its links. A
 * script in a shared screen runs next to it on a relay without SCREENS_HOST,
 * and could ask for it: only a person opening the page gets it. Browsers say
 * which in Sec-Fetch-Dest, and a script cannot change that.
 */
const opened = (request) => ['document', null].includes(request.headers.get('sec-fetch-dest'));

export async function home(request, env) {
  if (!opened(request)) return new Response('Open this page in a tab of its own.', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const nonce = crypto.randomUUID();
  const user = await userOf(request, env);
  if (!user) return html(gate(accessReady(env) || env.AUTH_DEV === '1'), nonce);
  const rooms = await accounts(env).rooms(user.email);
  const rows = await Promise.all(rooms.map(async (r) => ({ ...r, ...(await summary(env, r.room)) })));
  rows.sort(order);
  return html(
    dashboard(
      user,
      rows.filter((r) => r.role === 'owner'),
      rows.filter((r) => r.role !== 'owner'),
      nonce,
    ),
    nonce,
  );
}
