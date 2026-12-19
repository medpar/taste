import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** An error whose message is meant for the person or agent running the command. */
export class TasteError extends Error {}

export const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};

/** The path with its symlinks resolved, so /tmp and /private/tmp name one folder. A path that does not exist stays as it is. */
export const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};

export const mkdirp = (dir) => fs.mkdirSync(dir, { recursive: true });

export const mtime = (p) => {
  try {
    return Math.floor(fs.statSync(p).mtimeMs);
  } catch {
    return 0;
  }
};

/** Reads JSON. Returns `fallback` when the file is missing or half-written. */
export function readJSON(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (fallback !== null || e.code === 'ENOENT') return fallback;
    throw new TasteError(`${file} is not valid JSON: ${e.message}`);
  }
}

/** Writes through a temp file so a watcher never reads half a file. */
export function writeFile(file, data) {
  mkdirp(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

export const writeJSON = (file, obj) => writeFile(file, JSON.stringify(obj, null, 2) + '\n');

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

export const isInside = (parent, child) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

export const slug = (s) =>
  String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'untitled';

/** "03-new-evaluation.html" becomes "New evaluation". */
export function titleFromFile(file) {
  const base = file
    .replace(/\.(live\.json|note\.md)$/i, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^\d+[-_.]\s*/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return base ? base[0].toUpperCase() + base.slice(1) : file;
}

/** Reads the first bytes of a file, enough for the `taste` meta comment. */
export function readHead(file, bytes = 2048) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.toString('utf8', 0, n);
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * Parses the optional first-line comment of a screen:
 * `<!-- taste width=390 title="Home, mobile" -->` or `// taste width=390`.
 */
export function parseMeta(head) {
  const m = /(?:<!--|\/\/|\/\*)\s*taste\b([^\n]*?)(?:-->|\*\/|$)/m.exec(head);
  if (!m) return {};
  const out = {};
  const re = /([\w-]+)=(?:"([^"]*)"|'([^']*)'|(\S+))/g;
  let a;
  while ((a = re.exec(m[1]))) out[a[1]] = a[2] ?? a[3] ?? a[4];
  return out;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const now = () => new Date().toISOString();
