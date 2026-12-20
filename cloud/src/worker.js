import { Room } from './room.js';
import { Accounts } from './accounts.js';
import { account, mayShare, page, picture, signIn, userOf } from './auth.js';
import { home } from './home.js';
import { accessReady } from './access.js';
import { FRAME_SCRIPTS } from '../../ui/js/frame/scripts.js';

export { Room, Accounts };

/**
 * Taste's relay: the cloud copy of projects their owners shared. A link is
 * /s/<room><key>/: twelve characters name the room, twenty-four more say what
 * the link may do. The canvas is Taste's own UI, served from ../ui; the paths
 * it asks for (/api/state, /frame/...) reach the right room by the page that
 * asked, which the Referer names.
 */

const LINK = /^\/s\/([a-z0-9]{12})([A-Za-z0-9]{24})(\/.*)?$/;
const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const random = (n, set = ALNUM) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => set[b % set.length]).join('');
const text = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Links carry a key: pages never send it to another site.
const PRIVATE = { 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' };
// On every answer: no other site may frame the canvas or keep a window on it.
const GUARD = {
  ...PRIVATE,
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};
const local = (url) => url.hostname === '127.0.0.1' || url.hostname === 'localhost';

/** Too many requests from one address: `LIMIT_SIGNIN` for signing in and sharing, `LIMIT_ALL` for the rest. A relay without them is not limited. */
async function limited(env, request, url) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const signin = url.pathname === '/auth' || url.pathname === '/rooms' || url.pathname.startsWith('/account');
  const limiter = signin ? env.LIMIT_SIGNIN : env.LIMIT_ALL;
  if (!limiter) return false;
  const { success } = await limiter.limit({ key: `${signin ? 'signin' : 'all'}:${ip}` });
  return !success;
}

function linkOf(request, url) {
  const m = LINK.exec(url.pathname);
  if (m) return { room: m[1], key: m[2], rest: m[3] || '/', direct: true };
  const ref = request.headers.get('referer');
  if (!ref) return null;
  const r = new URL(ref);
  const n = r.origin === url.origin && LINK.exec(r.pathname);
  return n ? { room: n[1], key: n[2], rest: url.pathname, direct: false } : null;
}

async function asset(env, request, p) {
  const res = await env.ASSETS.fetch(new URL(p, request.url));
  return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), 'cache-control': 'no-cache' } });
}

let cachedIndexHtml = null;
let cachedFrameAgent = null;

/** Taste's canvas, told it is a shared copy and what this link may do. */
async function canvas(env, request, info, link) {
  if (!cachedIndexHtml) cachedIndexHtml = await (await env.ASSETS.fetch(new URL('/index.html', request.url))).text();
  const here = `/s/${link.room}${link.key}/`;
  const meta = { role: info.role, project: info.name, owner: info.owner, link: here, ready: info.ready, invited: info.invited, user: info.user, signIn: accessReady(env) || env.AUTH_DEV === '1' ? `/auth?to=${encodeURIComponent(here)}` : null };
  const head = `<meta name="taste-cloud" content="${esc(JSON.stringify(meta))}">`;
  return new Response(cachedIndexHtml.replace('<head>', `<head>\n${head}`), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...PRIVATE } });
}

const bytes = (s) => new TextEncoder().encode(s);
/** Compares two secrets in the same time whatever they hold. */
const same = (a, b) => bytes(a).length === bytes(b).length && crypto.subtle.timingSafeEqual(bytes(a), bytes(b));

/** POST /rooms: a new room, for the owner's Taste: signed in, or with the relay's SHARE_KEY. */
async function create(request, env, url) {
  const byKey = !!env.SHARE_KEY && same(request.headers.get('authorization') || '', `Bearer ${env.SHARE_KEY}`);
  const user = byKey ? null : await userOf(request, env);
  if (!byKey && !user) return text(env.SHARE_KEY ? 'Sign in to share, or use the relay’s key.' : 'Sign in to share.', 401);
  if (user && !mayShare(env, user)) return text(`Only the owner of this relay can share projects on it. You are signed in as ${user.email}.`, 403);
  const b = await request.json().catch(() => ({}));
  const room = random(12, 'abcdefghijklmnopqrstuvwxyz0123456789');
  const keys = { owner: random(24), edit: random(24), comment: random(24) };
  const owner = user ? user.name : String(b.owner || '').slice(0, 40);
  // A private copy, or any project on a relay set to DEFAULT_ACCESS=invited, starts invite-only.
  const mode = b.private || env.DEFAULT_ACCESS === 'invited' ? 'invited' : 'link';
  await env.ROOMS.get(env.ROOMS.idFromName(room)).init({ keys, room, name: String(b.name || 'Untitled').slice(0, 80), owner, ownerEmail: user?.email || null, mode });
  return Response.json({ room, keys, url: url.origin });
}

/** A link of an invited-only project, opened by someone not signed in or not invited. */
function gatePage(env, info, link) {
  const here = `/s/${link.room}${link.key}/`;
  const what = esc(info.name || 'This project');
  if (info.need === 'signin')
    return page(`Sign in to open ${info.name || 'this project'}`, `<p>${esc(info.owner || 'Its owner')} shares ${what} with the people they invited. Sign in with your email to open it.</p><a class="btn" href="/auth?to=${encodeURIComponent(here)}">Sign in</a>`, 401);
  return page(`${info.name || 'This project'} is not shared with you`, `<p>You are signed in as ${esc(info.email)}. Ask ${esc(info.owner || 'its owner')} to invite this email.</p>`, 403);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol === 'http:' && !local(url)) return Response.redirect(`https://${url.host}${url.pathname}${url.search}`, 301);
    if (await limited(env, request, url)) return new Response('Too many requests. Wait a minute and try again.', { status: 429, headers: { 'retry-after': '60', 'content-type': 'text/plain; charset=utf-8' } });
    const res = await route(request, env, url);
    if (res.status === 101 || res.webSocket) return res;
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(GUARD)) if (!out.headers.has(k) || k === 'x-frame-options') out.headers.set(k, v);
    if (url.protocol === 'https:') out.headers.set('strict-transport-security', 'max-age=31536000');
    return out;
  },
};

/** Where a request goes: the relay's own pages, an account, or a room by its link. */
async function route(request, env, url) {
  const p = url.pathname;
  if (p === '/') return home(request, env);
  if (p.startsWith('/ui/')) return asset(env, request, p.slice(3));
  if (p === '/rooms' && request.method === 'POST') return create(request, env, url);
  if (p === '/auth' && request.method === 'GET') return signIn(request, env, url);
  if (p === '/account' || p.startsWith('/account/')) return account(request, env, url);
  if (p.startsWith('/a/')) return picture(env, p.slice(3));
  // The script every screen loads to answer the canvas: the same for every room, cached per isolate.
  if (p === '/frame-agent.js' || p.endsWith('/frame-agent.js')) {
    if (!cachedFrameAgent) {
      const parts = await Promise.all(FRAME_SCRIPTS.map((f) => env.ASSETS.fetch(new URL(`/js/frame/${f}`, request.url)).then((r) => r.text())));
      const body = parts.join('\n');
      const digest = await crypto.subtle.digest('SHA-256', bytes(body));
      const etag = `"fa-${[...new Uint8Array(digest).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
      cachedFrameAgent = { body, etag };
    }
    const headers = { 'access-control-allow-origin': '*', 'cache-control': 'no-cache', etag: cachedFrameAgent.etag };
    if (request.headers.get('if-none-match') === cachedFrameAgent.etag) return new Response(null, { status: 304, headers });
    return new Response(cachedFrameAgent.body, { headers: { 'content-type': 'text/javascript; charset=utf-8', ...headers } });
  }
  const link = linkOf(request, url);
  if (!link) return text('Not found', 404);
  // Relative paths in the canvas need the trailing slash.
  if (link.direct && !LINK.exec(p)[3]) return Response.redirect(`${url.origin}${p}/${url.search}`, 302);
  // The player is a page of Taste's own; what it shows comes from the room's API, which checks the link.
  if (link.direct && link.rest === '/play') return asset(env, request, '/play.html');
  const headers = new Headers(request.headers);
  // Who is asking, as only the Worker can tell: never as the request says.
  headers.delete('x-taste-user');
  const user = await userOf(request, env);
  if (user) headers.set('x-taste-user', encodeURIComponent(JSON.stringify(user)));
  headers.set('x-taste-key', link.key);
  headers.set('x-taste-rest', link.rest);
  headers.set('x-taste-link', `/s/${link.room}${link.key}/`);
  const res = await env.ROOMS.get(env.ROOMS.idFromName(link.room)).fetch(new Request(request, { headers }));
  if (res.status === 101) return res;
  if (link.rest === '/' && res.ok) return canvas(env, request, await res.json(), link);
  if (link.rest === '/' && (res.status === 401 || res.status === 403)) return gatePage(env, await res.json(), link);
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(PRIVATE)) out.headers.set(k, v);
  return out;
}
