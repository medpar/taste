import { Buffer } from 'node:buffer';
import path from 'node:path';
import { existsSync, readFileSync, statSync } from './memfs.js';
import { attachmentHeaders, attachmentPath } from '../../src/core/attachments.js';
import { toCss } from '../../src/core/tokens/export.js';
import { allTokens, listSets, tokensVersion } from '../../src/core/tokens/store.js';
import { isInside } from '../../src/core/util.js';
import { serveFrame } from '../../src/server/frames.js';
import { mimeOf } from '../../src/server/respond.js';
import { fakeReq, fakeRes } from './node.js';
import { sha1 } from './store.js';

/**
 * The files a canvas and its screens load from a room: screens, their
 * stylesheets and bundles, images, thumbnails and attachments. Each answer
 * carries the file's fingerprint, the same however often the room slept, so
 * a browser that has the file is told so instead of getting it again.
 */

const ASSET = /\.(css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico)$/i;
const IMMUTABLE = { 'cache-control': 'private, max-age=31536000, immutable' };
// A file of the project opened as a page of its own runs no script: an SVG or an HTML file can carry one.
const RAW = { 'content-security-policy': 'sandbox', 'x-content-type-options': 'nosniff' };
const text = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

/** Whether the browser already has what `etag` names. Cloudflare marks the ones it compressed as weak (`W/`). */
export const has = (request, etag) => (request?.headers.get('if-none-match') || '').split(/,\s*/).some((x) => x.replace(/^W\//, '') === etag);

/**
 * A screen's own requests (its stylesheets, the fonts they load, its modules)
 * name the page that asked, not the link: so frames, and the paths inside
 * them, carry the link. The script every screen loads also says which
 * deployment it is from, so a browser keeps it until the next one.
 */
const linked = (html, link, version) =>
  html.replace(/(["'(])\/(repo\/|tokens\.css|frame-agent\.js|frame-js\/|vendor\/)/g, (_, q, p) => `${q}${link}${p === 'frame-agent.js' && version ? `${p}?v=${version}` : p}`);

/** One file of the room, by its path on the memory disk. */
export function bytes(room, abs, headers = {}, request = null) {
  const st = abs && statSync(abs, { throwIfNoEntry: false });
  if (!st?.isFile()) return text('Not found', 404);
  const etag = `"${(room.store.sha(abs) || `${st.size}-${Math.floor(st.mtimeMs)}`).slice(0, 16)}"`;
  const h = { 'cache-control': 'no-cache', ...headers, etag };
  if (has(request, etag)) return new Response(null, { status: 304, headers: h });
  return new Response(readFileSync(abs), { headers: { 'content-type': mimeOf(abs), ...h } });
}

function tokensCss(room, request, project, headers) {
  const key = `${tokensVersion(project)}:${listSets(project).join(',')}`;
  if (room._tokensCss?.key !== key) {
    const css = toCss(allTokens(project));
    room._tokensCss = { key, css, etag: `"${sha1(css).slice(0, 12)}"` };
  }
  const h = { 'cache-control': 'no-cache', ...headers, etag: room._tokensCss.etag };
  if (has(request, h.etag)) return new Response(null, { status: 304, headers: h });
  return new Response(room._tokensCss.css, { headers: { 'content-type': 'text/css; charset=utf-8', ...h } });
}

const inside = (base, rel) => {
  const abs = path.join(base, rel);
  return isInside(base, abs) ? abs : null;
};

/** `path` is what follows the link in the address, as it came. */
export async function serve(room, request, path_, url, t) {
  const { project } = t;
  const rest = decodeURIComponent(path_);
  const link = request.headers.get('x-taste-link') || '/';
  const versioned = url.searchParams.get('v') ? IMMUTABLE : {};
  if (rest === '/tokens.css') return tokensCss(room, request, project, versioned);

  // JSX screens and React are built on the owner's computer; its Taste uploads what they serve.
  const built = path.join(project.root, '.cache', 'cloud');
  const TYPE = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
  const snapshot = (p, extra = {}, asked = request) => bytes(room, inside(built, p), { 'content-type': TYPE[path.extname(p)] || 'text/html; charset=utf-8', ...extra }, asked);
  /** A screen, with the link in its paths and a fingerprint that covers both. */
  const page = async (res) => {
    if (!res.ok) return res;
    const etag = `"${sha1(`${res.headers.get('etag') || ''}${link}${room.store.version}`).slice(0, 16)}"`;
    const headers = new Headers(res.headers);
    if (res.headers.get('etag')) headers.set('etag', etag);
    if (res.headers.get('etag') && has(request, etag)) return new Response(null, { status: 304, headers });
    return new Response(linked(await res.text(), link, room.store.version), { status: res.status, headers });
  };
  if (rest.startsWith('/frame/')) {
    const id = rest.slice(7);
    const v = url.searchParams.get('v');
    if (/\.(jsx|tsx)$/.test(id)) return v ? text('Earlier versions of JSX screens open on the owner’s computer.', 404) : page(snapshot(`frame/${id}`, {}, null));
    // A file next to the screens, which one of them names by a relative path.
    if (!/\.html$/.test(id)) return bytes(room, inside(path.join(project.root, 'pages'), id), RAW, request);
    const res = fakeRes();
    await serveFrame(t, fakeReq('GET', {}, Buffer.alloc(0)), res, id, v);
    return page(res.toResponse());
  }
  if (rest.startsWith('/frame-js/')) return snapshot(rest.slice(1), versioned);
  if (rest.startsWith('/vendor/')) return snapshot(rest.slice(1), { 'cache-control': 'private, max-age=86400' });
  if (rest.startsWith('/file/')) return bytes(room, inside(path.join(project.root, 'pages'), rest.slice(6)), { ...RAW, ...versioned }, request);
  if (rest.startsWith('/attachment/')) {
    const name = rest.slice(12);
    return bytes(room, attachmentPath(project, name), attachmentHeaders(name), request);
  }
  if (rest.startsWith('/shot/')) return bytes(room, inside(t.shooter.dir(), rest.slice(6)), { ...RAW, ...versioned }, request);
  if (rest.startsWith('/repo/')) {
    const ok = ASSET.test(rest) && !rest.split('/').some((s) => s.startsWith('.'));
    return bytes(room, ok ? inside(project.repo, rest.slice(6)) : null, { ...RAW, ...versioned }, request);
  }
  for (const dir of project.config.public || []) {
    const base = path.resolve(project.root, String(dir));
    // The project's settings come from its files: a folder outside the project is not one of its folders.
    const abs = isInside(project.repo, base) ? inside(base, rest) : null;
    if (abs && existsSync(abs) && statSync(abs).isFile()) return bytes(room, abs, { ...RAW, ...versioned }, request);
  }
  return text('Not found', 404);
}
