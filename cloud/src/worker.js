import { Room } from './room.js';
import { Accounts } from './accounts.js';
import { account, mayShare, page, picture, signIn, userOf } from './auth.js';
import { home } from './home.js';
import { accessReady } from './access.js';
import { refusal, remember, turnedAway } from './guard.js';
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
const text = (body, status = 200, headers = {}) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });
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

/**
 * Screens hold scripts that others wrote. On a relay with SCREENS_HOST they
 * run at that address, another origin: they cannot read the front page, the
 * account or the project's API of whoever opens them, nor move the tab away.
 */
const SCREENS = {
  ...PRIVATE,
  'content-security-policy': 'sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads',
  'permissions-policy': GUARD['permissions-policy'],
};

/** The scripts a page of the relay may run: its own files, and those it wrote inline, named by `nonce`. */
const scripts = (nonce) => `script-src 'self' 'nonce-${nonce}'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'`;
/** Which deployment this is: the interface's files are kept by browsers until it changes. */
const versionOf = (env) => String(env.VERSION?.id || '').slice(0, 8);

function linkOf(request, url) {
  const m = LINK.exec(url.pathname);
  if (m) return { room: m[1], key: m[2], rest: m[3] || '/', direct: true };
  const ref = request.headers.get('referer');
  if (!ref || !URL.canParse(ref)) return null;
  const r = new URL(ref);
  const n = r.origin === url.origin && LINK.exec(r.pathname);
  return n ? { room: n[1], key: n[2], rest: url.pathname, direct: false } : null;
}

/**
 * A file of the interface. Pages name them under /ui/~<deployment>/, which
 * never changes, so a browser asks for each once per deployment instead of
 * about a hundred of them every time a canvas opens.
 */
async function asset(env, request, p) {
  const m = /^\/~([^/]+)(\/.*)$/.exec(p);
  const res = await env.ASSETS.fetch(new Request(new URL(m ? m[2] : p, request.url), { headers: request.headers }));
  const keep = m && m[1] === versionOf(env) && res.ok ? 'public, max-age=31536000, immutable' : 'no-cache';
  return new Response(res.body, { status: res.status, headers: { ...Object.fromEntries(res.headers), 'cache-control': keep } });
}

const pages = new Map();
let cachedFrameAgent = null;

/** One of the interface's pages, with its files under this deployment's path and its inline scripts named. */
async function pageOf(env, request, name, head = '') {
  if (!pages.has(name)) {
    const res = await env.ASSETS.fetch(new URL(name, request.url));
    const v = versionOf(env);
    pages.set(name, (await res.text()).replace(/(["'])\/ui\//g, v ? `$1/ui/~${v}/` : '$1/ui/'));
  }
  const nonce = random(20);
  const body = pages.get(name).replace('<head>', () => `<head>\n${head}`).replaceAll('<script>', `<script nonce="${nonce}">`);
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...PRIVATE, 'content-security-policy': scripts(nonce) } });
}

/** Taste's canvas, told it is a shared copy and what this link may do. */
async function canvas(env, request, info, link) {
  const here = `/s/${link.room}${link.key}/`;
  const meta = { role: info.role, project: info.name, owner: info.owner, link: here, ready: info.ready, invited: info.invited, user: info.user, signIn: accessReady(env) || env.AUTH_DEV === '1' ? `/auth?to=${encodeURIComponent(here)}` : null };
  return pageOf(env, request, '/index.html', `<meta name="taste-cloud" content="${esc(JSON.stringify(meta))}">`);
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
    const screens = !!env.SCREENS_HOST && url.host === env.SCREENS_HOST;
    let res;
    try {
      res = (await turnedAway(request, env, url)) || (await (screens ? screen(request, env, url) : route(request, env, url)));
    } catch (e) {
      // A daily limit reached, or a fault: said plainly, and not asked again at once.
      console.error(e);
      res = text('The relay could not answer. Try again in a minute.', 503, { 'retry-after': '60', 'cache-control': 'no-store' });
    }
    if (res.status === 101 || res.webSocket) return res;
    const out = new Response(res.body, res);
    if (screens) for (const [k, v] of Object.entries(SCREENS)) out.headers.set(k, v);
    else for (const [k, v] of Object.entries(GUARD)) if (!out.headers.has(k) || k === 'x-frame-options') out.headers.set(k, v);
    if (url.protocol === 'https:') out.headers.set('strict-transport-security', 'max-age=31536000');
    return out;
  },
};

/** The script every screen loads to answer the canvas: the same for every room, kept while this isolate lives. */
async function frameAgent(request, env, url) {
  if (!cachedFrameAgent) {
    const parts = await Promise.all(FRAME_SCRIPTS.map((f) => env.ASSETS.fetch(new URL(`/js/frame/${f}`, request.url)).then((r) => r.text())));
    const body = parts.join('\n');
    const digest = await crypto.subtle.digest('SHA-256', bytes(body));
    cachedFrameAgent = { body, etag: `"fa-${[...new Uint8Array(digest).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')}"` };
  }
  const v = versionOf(env);
  const headers = { 'access-control-allow-origin': '*', 'cache-control': v && url.searchParams.get('v') === v ? 'public, max-age=31536000, immutable' : 'no-cache', etag: cachedFrameAgent.etag };
  if ((request.headers.get('if-none-match') || '').replace(/^W\//, '') === cachedFrameAgent.etag) return new Response(null, { status: 304, headers });
  return new Response(cachedFrameAgent.body, { headers: { 'content-type': 'text/javascript; charset=utf-8', ...headers } });
}

/** Asks a link's room, unless it refused the same link a moment ago. Only what the Worker found out goes in `x-taste-*`, never what the request says of itself. */
async function ask(request, env, link, extra = {}) {
  const no = refusal(link);
  if (no) return no;
  const headers = new Headers(request.headers);
  const name = headers.get('x-taste-name');
  for (const k of [...headers.keys()]) if (k.startsWith('x-taste-')) headers.delete(k);
  if (name) headers.set('x-taste-name', name);
  for (const [k, v] of Object.entries({ 'x-taste-key': link.key, 'x-taste-rest': link.rest, 'x-taste-link': `/s/${link.room}${link.key}/`, ...extra })) headers.set(k, v);
  const res = await env.ROOMS.get(env.ROOMS.idFromName(link.room)).fetch(new Request(request, { headers }));
  return remember(link, res, request, env);
}

/** The screens' own address (SCREENS_HOST): screens and the files they load, read only, without anyone's session. */
async function screen(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Method not allowed.', 405);
  if (url.pathname.endsWith('/frame-agent.js')) return frameAgent(request, env, url);
  const link = linkOf(request, url);
  return link ? ask(request, env, link, { 'x-taste-screens': '1' }) : text('Not found', 404);
}

/** Where a request goes: the relay's own pages, an account, or a room by its link. */
async function route(request, env, url) {
  const p = url.pathname;
  if (p === '/') return home(request, env);
  if (p.startsWith('/ui/')) return asset(env, request, p.slice(3));
  if (p === '/rooms' && request.method === 'POST') return create(request, env, url);
  if (p === '/auth' && request.method === 'GET') return signIn(request, env, url);
  if (p === '/account' || p.startsWith('/account/')) return account(request, env, url);
  if (p.startsWith('/a/')) return picture(env, p.slice(3));
  if (p.endsWith('/frame-agent.js')) return frameAgent(request, env, url);
  const link = linkOf(request, url);
  if (!link) return text('Not found', 404);
  // Relative paths in the canvas need the trailing slash.
  if (link.direct && !LINK.exec(p)[3]) return Response.redirect(`${url.origin}${p}/${url.search}`, 302);
  // The player is a page of Taste's own; what it shows comes from the room's API, which checks the link.
  if (link.direct && link.rest === '/play') return pageOf(env, request, '/play.html');
  // Who is asking, as only the Worker can tell.
  const user = await userOf(request, env);
  const res = await ask(request, env, link, user ? { 'x-taste-user': encodeURIComponent(JSON.stringify(user)) } : {});
  if (res.status === 101) return res;
  if (link.rest === '/' && res.ok) return canvas(env, request, await res.json(), link);
  if (link.rest === '/' && (res.status === 401 || res.status === 403)) return gatePage(env, await res.json(), link);
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(PRIVATE)) out.headers.set(k, v);
  return out;
}
