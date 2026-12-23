/**
 * What the Worker turns away by itself, before a request reaches a Durable
 * Object: too many from one address, links that were just refused, addresses
 * that keep guessing, and requests another site makes. The limits are the
 * `ratelimits` of wrangler.toml; a relay without them is not limited. What is
 * remembered here lives in memory, for a while and for one machine: it saves
 * work, and nothing is less safe when it is gone.
 */

const text = (body, status, headers = {}) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const MANY = 5000;

/** A map that forgets each entry after its time, and everything when it is full. */
export class Brief {
  constructor(now = Date.now) {
    this.now = now;
    this.map = new Map();
  }
  get(k) {
    const e = this.map.get(k);
    if (e && e.until <= this.now()) return void this.map.delete(k);
    return e?.v;
  }
  set(k, v, seconds) {
    if (this.map.size >= MANY) this.map.clear();
    this.map.set(k, { v, until: this.now() + seconds * 1000 });
  }
}

/** Who asks, to count them: an IPv4 address, or the /64 network of an IPv6 one, since each home or server has a whole one to itself. */
export function network(ip) {
  if (!ip) return 'local';
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return `${all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

const guessing = new Brief(); // networks that asked for too many links that are not there
const refused = new Brief(); // links a room just refused, with its answer
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const reads = (request) => request.method === 'GET' || request.method === 'HEAD';

/** The limits a request counts for, the narrow ones first. */
export function limitersOf(request, url) {
  const p = url.pathname;
  const out = [];
  if (p === '/auth' || p === '/rooms' || p.startsWith('/account')) out.push('LIMIT_SIGNIN');
  else if (p.endsWith('/ws')) out.push('LIMIT_SOCKET');
  // The owner's Taste sends big files one request each: only its own key opens /sync.
  else if (!reads(request) && !/^\/s\/[^/]+\/sync\//.test(p)) out.push('LIMIT_WRITE');
  return [...out, 'LIMIT_ALL'];
}

/** The answer for a request that goes no further, or null. */
export async function turnedAway(request, env, url) {
  if (!METHODS.has(request.method)) return text('Method not allowed.', 405);
  const from = network(request.headers.get('cf-connecting-ip'));
  if (guessing.get(from)) return text('Too many links that do not exist. Wait a few minutes and try again.', 429, { 'retry-after': '300' });
  if (foreign(request, url)) return text('Another site may not do this.', 403);
  for (const name of limitersOf(request, url)) {
    if (env[name] && !(await env[name].limit({ key: `${name}:${from}` })).success) return text('Too many requests. Wait a minute and try again.', 429, { 'retry-after': '60' });
  }
  return null;
}

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/**
 * True for a change, or a socket, asked by a page of another site: a browser
 * always says which in Origin. The owner's own canvas, on their computer,
 * joins the room's socket; Taste itself sends no Origin.
 */
export function foreign(request, url) {
  const origin = request.headers.get('origin');
  if (!origin || origin === url.origin) return false;
  if (url.pathname.endsWith('/ws')) return !LOOPBACK.test(origin);
  return !reads(request);
}

/** What a room answered for this link a moment ago, when it was a refusal. */
export function refusal(link) {
  const r = refused.get(link.room + link.key);
  return r ? text(r.body, r.status, r.headers) : null;
}

/**
 * Remembers a room's refusal, so the next requests on that link do not wake
 * it: a link that is off for a minute, a link past its day for up to ten. An
 * address that asks for many different links that are not there is guessing.
 */
export async function remember(link, res, request, env) {
  const off = res.headers.get('x-taste-off');
  if (!off) return res;
  const headers = { ...(res.headers.get('retry-after') ? { 'retry-after': res.headers.get('retry-after') } : {}) };
  const body = await res.text();
  refused.set(link.room + link.key, { status: res.status, body, headers }, Math.min(600, +off || 60));
  if (res.status === 404) await missed(request, env);
  return text(body, res.status, headers);
}

/** Counts a link or a session that does not exist against whoever asked. */
export async function missed(request, env) {
  const from = network(request.headers.get('cf-connecting-ip'));
  if (env.LIMIT_MISS && !(await env.LIMIT_MISS.limit({ key: from })).success) guessing.set(from, true, 300);
}
