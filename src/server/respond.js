import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.pdf': 'application/pdf',
};

const COMPRESSIBLE = /^(?:text\/|application\/json|image\/svg\+xml)/;
// Localhost loopback is faster raw for small payloads; gzip pays off above 32 KB.
const GZIP_MIN = 32 * 1024;
const acceptsGzip = (req) => typeof req?.headers?.['accept-encoding'] === 'string' && req.headers['accept-encoding'].includes('gzip');

export const mimeOf = (file) => MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';

export function send(res, status, body = '', headers = {}) {
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  const base = { 'cache-control': 'no-cache', ...headers };
  if (status !== 304 && status !== 204 && !('content-length' in base)) base['content-length'] = buf.length;
  res.writeHead(status, base);
  res.end(status === 304 || status === 204 ? '' : buf);
}

/** Sends a text/JSON/SVG payload, using fast gzip for large payloads when the client accepts it. */
export function sendBody(req, res, status, body, type, headers = {}) {
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  const h = { 'content-type': type, 'cache-control': 'no-cache', ...headers };
  if (h.etag && req?.headers?.['if-none-match'] === h.etag) {
    const { 'content-type': _, 'content-length': __, ...keep } = h;
    return send(res, 304, '', keep);
  }
  if (status === 200 && buf.length >= GZIP_MIN && COMPRESSIBLE.test(type) && acceptsGzip(req)) {
    const gz = zlib.gzipSync(buf, { level: 1 });
    return send(res, 200, gz, { ...h, 'content-encoding': 'gzip', vary: 'accept-encoding' });
  }
  return send(res, status, buf, h);
}

export const json = (res, obj, status = 200) => send(res, status, JSON.stringify(obj), { 'content-type': MIME['.json'] });

export function sendJson(req, res, obj, status = 200, { etag: wantEtag = false, headers = {} } = {}) {
  const str = JSON.stringify(obj);
  const h = { ...headers };
  if (wantEtag && status === 200) h.etag = `"${crypto.createHash('sha1').update(str).digest('hex').slice(0, 14)}"`;
  return sendBody(req, res, status, str, MIME['.json'], h);
}

export const html = (res, body) => send(res, 200, body, { 'content-type': MIME['.html'] });
export const text = (res, body, type = 'text/plain; charset=utf-8', headers = {}) => send(res, 200, body, { 'content-type': type, ...headers });
export const notFound = (res, what = 'Not found') => send(res, 404, what, { 'content-type': 'text/plain; charset=utf-8' });

/** Streams a file, answering 304 when the browser already has this version. */
export function sendFile(req, res, file, headers = {}) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return notFound(res);
  }
  if (!st.isFile()) return notFound(res);
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  if (req.headers['if-none-match'] === etag) return send(res, 304, '', { ...headers, etag });
  const type = mimeOf(file);
  if (st.size >= GZIP_MIN && st.size <= 512 * 1024 && COMPRESSIBLE.test(type) && acceptsGzip(req)) {
    try {
      const gz = zlib.gzipSync(fs.readFileSync(file), { level: 1 });
      return send(res, 200, gz, { 'content-type': type, etag, 'cache-control': 'no-cache', ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' });
    } catch {}
  }
  res.writeHead(200, { 'content-type': type, 'content-length': st.size, etag, 'cache-control': 'no-cache', ...headers });
  const stream = fs.createReadStream(file);
  stream.on('error', () => (res.headersSent ? res.destroy() : notFound(res)));
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

const bundledCache = new Map(); // listKey -> { at, etag, body, gz }

/** Several files sent as one, such as the scripts injected into every frame. */
export function sendFiles(req, res, files, headers = {}) {
  const listKey = files.join('\0');
  const now = Date.now();
  let entry = bundledCache.get(listKey);
  // Short stat-TTL avoids hundreds of redundant statSync syscalls when many artboards load at once.
  if (!entry || now - entry.at > 1000) {
    let st;
    try {
      st = files.map((f) => fs.statSync(f));
    } catch {
      return notFound(res);
    }
    const etag = `"${st.map((s) => `${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}`).join('.')}"`;
    if (entry && entry.etag === etag) {
      entry.at = now;
    } else {
      const body = Buffer.concat(files.map((f) => fs.readFileSync(f)));
      const gz = body.length >= GZIP_MIN ? zlib.gzipSync(body, { level: 1 }) : null;
      entry = { at: now, etag, body, gz };
      if (bundledCache.size >= 16) bundledCache.delete(bundledCache.keys().next().value);
      bundledCache.set(listKey, entry);
    }
  }
  if (req.headers['if-none-match'] === entry.etag) return send(res, 304, '', { ...headers, etag: entry.etag });
  const type = mimeOf(files[0]);
  if (entry.gz && acceptsGzip(req)) {
    return send(res, 200, entry.gz, { 'content-type': type, etag: entry.etag, 'cache-control': 'no-cache', ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' });
  }
  return send(res, 200, entry.body, { 'content-type': type, etag: entry.etag, 'cache-control': 'no-cache', ...headers });
}

export function readBody(req, limit = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Too large.'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function readJson(req) {
  const buf = await readBody(req, 8 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw Object.assign(new Error('The request body is not valid JSON.'), { status: 400 });
  }
}
