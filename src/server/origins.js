import { canvasDrafts } from './daemon.js';
import { send } from './respond.js';

/**
 * Two ports on one loopback address. The canvas and its API answer on the
 * first; the drafts load from the second, which makes them another origin. A
 * script inside a draft (written by an agent, or by someone with an edit link)
 * can then animate its own screen and nothing else: it cannot read the
 * project's state, change a file or start an agent. Both are the same site to
 * a browser, so the screens stay in the canvas's own process: in one of their
 * own, each step of a zoom would wait for them.
 */

export const CANVAS_HOST = '127.0.0.1';
const HOSTS = new Set([CANVAS_HOST, 'localhost']);

/** What the drafts' port never serves: the canvas, the dashboard and everything they call. */
const CANVAS_ONLY = /^\/(?:$|play$|split$|home(?:\/|$))/;

const hostOf = (req) => (req.headers.host || '').replace(/:\d+$/, '');
export const urlOf = (port) => `http://${CANVAS_HOST}:${port}`;

/** Raw files of the project opened as a page at the canvas's address run no script. Images and styles are not affected. */
export const RAW = { 'content-security-policy': 'sandbox' };

/**
 * The canvas only sits inside another canvas or the dashboard (the split
 * view), never inside a draft or a live screen. The page around it is named by
 * the referrer; one that hides it gets nothing.
 */
export function framed(ctx, req) {
  let ok = false;
  try {
    const u = new URL(req.headers.referer);
    ok = u.hostname === CANVAS_HOST && !ctx.sources.ports().includes(+u.port) && u.port !== String(ctx.draftsPort) && !canvasDrafts().includes(+u.port);
  } catch {}
  return { 'content-security-policy': `frame-ancestors ${ok ? `http://${CANVAS_HOST}:*` : "'none'"}` };
}

/** Only pages the canvas served may change anything. */
function originAllowed(origin, port) {
  try {
    const u = new URL(origin);
    return HOSTS.has(u.hostname) && u.port === String(port);
  } catch {
    return false;
  }
}

/** Answers a request that came to the wrong port, or from the wrong page. True when it did. */
export function turnedAway(ctx, req, res, p, drafts) {
  const host = hostOf(req);
  const origin = req.headers.origin;
  if (!HOSTS.has(host) || (req.method !== 'GET' && origin && !originAllowed(origin, ctx.port))) {
    send(res, 403, 'Forbidden');
    return true;
  }
  if (drafts && p.startsWith('/api/')) {
    send(res, 403, `The canvas answers at ${ctx.url}.`);
    return true;
  }
  // One address for each: a canvas opened at localhost would be another site than its drafts.
  const at = drafts ? (CANVAS_ONLY.test(p) ? ctx.port : 0) : p.startsWith('/frame/') ? ctx.draftsPort : host !== CANVAS_HOST && CANVAS_ONLY.test(p) ? ctx.port : 0;
  if (!at) return false;
  send(res, 307, '', { location: urlOf(at) + req.url });
  return true;
}
