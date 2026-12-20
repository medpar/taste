import fs from 'node:fs';
import path from 'node:path';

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
};

export const mimeOf = (file) => MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';

export function send(res, status, body = '', headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-cache', ...headers });
  res.end(body);
}

export const json = (res, obj, status = 200) => send(res, status, JSON.stringify(obj), { 'content-type': MIME['.json'] });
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
  if (req.headers['if-none-match'] === etag) return send(res, 304, '', { etag });
  res.writeHead(200, { 'content-type': mimeOf(file), 'content-length': st.size, etag, 'cache-control': 'no-cache', ...headers });
  fs.createReadStream(file).pipe(res);
}

const bundledCache = new Map(); // etag -> Buffer

/** Several files sent as one, such as the scripts injected into every frame. */
export function sendFiles(req, res, files, headers = {}) {
  let st;
  try {
    st = files.map((f) => fs.statSync(f));
  } catch {
    return notFound(res);
  }
  const etag = `"${st.map((s) => `${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}`).join('.')}"`;
  if (req.headers['if-none-match'] === etag) return send(res, 304, '', { etag });
  const key = `${files.join('\0')}|${etag}`;
  let body = bundledCache.get(key);
  if (!body) {
    body = Buffer.concat(files.map((f) => fs.readFileSync(f)));
    if (bundledCache.size > 16) bundledCache.clear();
    bundledCache.set(key, body);
  }
  res.writeHead(200, { 'content-type': mimeOf(files[0]), 'content-length': body.length, etag, 'cache-control': 'no-cache', ...headers });
  res.end(body);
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
