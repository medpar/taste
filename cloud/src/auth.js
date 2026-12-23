import { accessEmail, accessReady } from './access.js';
import { missed } from './guard.js';

/**
 * Signing in. /auth is the one path Cloudflare Access guards: past it, the
 * relay knows the person's email, makes them a session and hands it back,
 * to Taste on their computer (a loopback address it named) or, for a link
 * opened in a browser, in a cookie. /account is what a session may do: read
 * and change the profile, list the shared projects, sign out.
 */

const COOKIE = 'taste_session';
const PICTURE = 256 << 10;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const json = (obj, status = 200, headers = {}) => Response.json(obj, { status, headers: { 'cache-control': 'no-store', ...headers } });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const accounts = (env) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts'));

/** Only the emails in the relay's OWNERS secret may share projects on it, when it has one. */
export const mayShare = (env, user) => !env.OWNERS || env.OWNERS.toLowerCase().split(/[\s,]+/).filter(Boolean).includes(user.email);

/** A short page of the relay's own, for what is not the canvas. */
export function page(title, body, status = 200, headers = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark;font:15px/1.5 system-ui,-apple-system,sans-serif}body{max-width:420px;margin:18vh auto;padding:0 24px}h1{font-size:20px;margin:0 0 8px}p{margin:0 0 16px;color:GrayText}a.btn{display:inline-block;padding:7px 14px;border-radius:6px;background:#2468f2;color:#fff;text-decoration:none;font-weight:500}a.btn:focus-visible{outline:2px solid #2468f2;outline-offset:2px}</style></head>
<body><h1>${esc(title)}</h1>${body}</body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex', ...headers } });
}

/** The session a request carries: `Authorization: Bearer` from Taste, the cookie from a browser. */
export function tokenOf(request) {
  const a = request.headers.get('authorization') || '';
  if (a.startsWith('Bearer ')) return a.slice(7).trim() || null;
  const c = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9]{40})`).exec(request.headers.get('cookie') || '');
  return c ? c[1] : null;
}

// Who a token belongs to, for a minute, so a canvas loading its frames does not ask each time.
const seen = new Map();
const forget = (token) => seen.delete(token);

/** The signed-in person behind a request, `{id, email, name, color, pic}`, or null. */
export async function userOf(request, env) {
  const token = tokenOf(request);
  if (!token || !/^[A-Za-z0-9]{40}$/.test(token)) return null;
  const hit = seen.get(token);
  if (hit && Date.now() - hit.at < 60e3) return hit.user;
  const user = await accounts(env).session(token);
  // A session that does not exist, over and over with another token, is someone guessing.
  if (!user) await missed(request, env);
  if (seen.size > 1000) seen.clear();
  seen.set(token, { user, at: Date.now() });
  return user;
}

const loopback = (to) => {
  try {
    const u = new URL(to);
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) ? u : null;
  } catch {
    return null;
  }
};

/** A path of this relay to go back to, whatever `to` says: `//site` and `/\\site` would leave it. */
const local = (to, url) => {
  if (!to.startsWith('/') || !URL.canParse(to, url.origin)) return '/';
  const u = new URL(to, url.origin);
  return u.origin === url.origin ? u.pathname + u.search + u.hash : '/';
};

const cookie = (token, url, age = 180 * 86400) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;

/** GET /auth?to=…&state=…: Access has checked the person's email; make the session and go back. */
export async function signIn(request, env, url) {
  // Working on the relay itself (wrangler dev, AUTH_DEV=1 in .dev.vars) the email comes in the address.
  const dev = env.AUTH_DEV === '1' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (!dev && !accessReady(env)) return page('Sign-in is not set up on this relay', '<p>Its owner turns it on with Cloudflare Access: see the relay’s README.</p>', 503);
  if (dev && !url.searchParams.get('email')) {
    const keep = ['to', 'state'].map((k) => `<input type="hidden" name="${k}" value="${esc(url.searchParams.get(k) || '')}">`).join('');
    return page('Sign in (local relay)', `<p>On a deployed relay Cloudflare Access asks for the email and sends a code.</p><form>${keep}<input name="email" type="email" required autofocus placeholder="you@example.com"> <button>Sign in</button></form>`);
  }
  const email = dev ? String(url.searchParams.get('email') || '').trim().toLowerCase() : await accessEmail(request.headers.get('cf-access-jwt-assertion'), env).catch(() => null);
  if (!email || !email.includes('@')) return page('Taste could not sign you in', '<p>Cloudflare Access did not vouch for this request. Close this tab and sign in again from Taste.</p>', 403);
  const { token } = await accounts(env).signIn(email);
  const to = url.searchParams.get('to') || '/';
  const back = loopback(to);
  if (back) {
    back.searchParams.set('token', token);
    back.searchParams.set('state', url.searchParams.get('state') || '');
    return Response.redirect(back.toString(), 302);
  }
  return new Response(null, { status: 302, headers: { location: local(to, url), 'set-cookie': cookie(token, url), 'cache-control': 'no-store' } });
}

/**
 * /account: the signed-in person's own. Only Taste calls it, with its bearer
 * token; the browser's cookie may only sign out. So a script in a shared
 * screen, which runs on this origin, cannot read your rooms or change you.
 */
export async function account(request, env, url) {
  const token = tokenOf(request);
  const bearer = (request.headers.get('authorization') || '').startsWith('Bearer ');
  if (!bearer && !(request.method === 'POST' && url.pathname === '/account/out')) return json({ error: 'Sign in from Taste.' }, 401);
  const user = await userOf(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const a = accounts(env);
  const route = `${request.method} ${url.pathname}`;
  if (route === 'GET /account') return json({ ...user, owner: mayShare(env, user) });
  if (route === 'PATCH /account') {
    forget(token);
    return json(await a.update(user.email, await request.json().catch(() => ({}))));
  }
  if (route === 'PUT /account/picture') {
    const type = (request.headers.get('content-type') || '').split(';')[0].trim();
    if (!TYPES.has(type)) return json({ error: 'A picture is a PNG, JPEG or WebP image.' }, 415);
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > PICTURE) return json({ error: 'That picture is too big: 256 KB at most.' }, 413);
    forget(token);
    return json(await a.setPicture(user.email, bytes, type));
  }
  if (route === 'DELETE /account/picture') {
    forget(token);
    return json(await a.setPicture(user.email, null));
  }
  if (route === 'GET /account/rooms') return json({ rooms: await a.rooms(user.email) });
  if (route === 'POST /account/out') {
    forget(token);
    await a.signOut(token);
    // The relay's front page signs out with a form, and goes back to it.
    if (url.searchParams.get('to') === '/') return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': cookie('', url, 0) } });
    return json({ ok: true }, 200, { 'set-cookie': cookie('', url, 0) });
  }
  return json({ error: 'No such endpoint.' }, 404);
}

/** GET /a/<id>: someone's picture, for pointers and avatars. */
export async function picture(env, id) {
  const p = /^[a-z0-9]{12}$/.test(id) ? await accounts(env).picture(id) : null;
  if (!p) return new Response('Not found', { status: 404 });
  return new Response(p.bytes, { headers: { 'content-type': p.type, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'access-control-allow-origin': '*' } });
}
