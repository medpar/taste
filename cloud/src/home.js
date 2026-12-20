import { accessReady } from './access.js';
import { accounts, userOf } from './auth.js';
import { dashboard, gate } from './home-page.js';

/**
 * The relay's front page, Taste's dashboard in a browser. Signed in, it lists
 * your projects (the private copy of every project your Taste keeps here, and
 * the ones you shared) and the projects others shared with you, each with its
 * cover and size, as each room tells. Signed out, it offers to sign in.
 */

const html = (body) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex' } });

/** What a room says about itself; a room that does not answer in time is listed without it. */
async function summary(env, room) {
  const late = new Promise((done) => setTimeout(() => done(null), 2500));
  const said = env.ROOMS.get(env.ROOMS.idFromName(room)).summary().catch(() => null);
  return (await Promise.race([said, late])) || { ready: true };
}

/** The most recently edited first, as Taste lists its recents; projects on their way last. */
const order = (a, b) => (b.ready - a.ready) || String(b.edited || '').localeCompare(String(a.edited || '')) || String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });

export async function home(request, env) {
  const user = await userOf(request, env);
  if (!user) return html(gate(accessReady(env) || env.AUTH_DEV === '1'));
  const rooms = await accounts(env).rooms(user.email);
  const rows = await Promise.all(rooms.map(async (r) => ({ ...r, ...(await summary(env, r.room)) })));
  rows.sort(order);
  return html(
    dashboard(
      user,
      rows.filter((r) => r.role === 'owner'),
      rows.filter((r) => r.role !== 'owner'),
    ),
  );
}
