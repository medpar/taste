import { Buffer } from 'node:buffer';
import path from 'node:path';

/**
 * The disk a shared project lives on in the cloud: the synchronous part of
 * `node:fs` that Taste's core uses, over files kept in memory and written
 * through to the Durable Object's storage. The Worker's bundle aliases
 * `node:fs` to this module, so the core runs unchanged.
 *
 * Folders are implied by the files in them, as in object storage, plus the
 * ones made empty with mkdirSync.
 */

const files = new Map(); // abs path -> { data: Buffer | null, size, mtime }
const dirs = new Set(['/']);
const mounts = new Map(); // prefix -> { load, write, remove }

/**
 * Gives a room its part of the disk, `prefix`, filled from storage, and says
 * where its writes go. Several rooms can share one isolate, each under its own
 * prefix. `list` is [path, size, mtime][], with paths inside the prefix.
 */
export function mountDisk(prefix, list, hooks) {
  for (const k of [...files.keys()]) if (k.startsWith(prefix + '/')) files.delete(k);
  for (const [p, size, mtime] of list) files.set(norm(p), { data: null, size, mtime });
  mkdirSync(prefix);
  mounts.set(prefix, hooks);
}

const none = { load: () => null, write: () => {}, remove: () => {} };
const hooksOf = (p) => {
  for (const [prefix, h] of mounts) if (p.startsWith(prefix + '/')) return h;
  return none;
};

/** Writes a file without telling the hooks: for what storage already holds. */
export function putQuiet(p, data, mtime = Date.now()) {
  const buf = Buffer.from(data);
  files.set(norm(p), { data: buf, size: buf.length, mtime });
}

export const diskFiles = (prefix) => [...files.keys()].filter((k) => k.startsWith(prefix + '/'));

const norm = (p) => path.posix.resolve('/', String(p));
const fail = (code, p) => Object.assign(new Error(`${code}: ${p}`), { code, path: p });
const isDir = (p) => {
  if (dirs.has(p)) return true;
  const pre = p.endsWith('/') ? p : p + '/';
  for (const k of files.keys()) if (k.startsWith(pre)) return true;
  return false;
};
const content = (p, f) => (f.data ??= Buffer.from(hooksOf(p).load(p) || new Uint8Array(0)));
const stats = (file, f) => ({
  isFile: () => file,
  isDirectory: () => !file,
  isSymbolicLink: () => false,
  size: f ? f.size : 0,
  mtimeMs: f ? f.mtime : 0,
  mtime: new Date(f ? f.mtime : 0),
});

export function existsSync(p) {
  p = norm(p);
  return files.has(p) || isDir(p);
}

export function statSync(p, opts) {
  p = norm(p);
  const f = files.get(p);
  if (f) return stats(true, f);
  if (isDir(p)) return stats(false, null);
  if (opts?.throwIfNoEntry === false) return undefined;
  throw fail('ENOENT', p);
}
export const lstatSync = statSync;

export function accessSync(p) {
  if (!existsSync(p)) throw fail('ENOENT', norm(p));
}

export function realpathSync(p) {
  accessSync(p);
  return norm(p);
}
realpathSync.native = realpathSync;

export function readFileSync(p, opts) {
  p = norm(p);
  const f = files.get(p);
  if (!f) throw fail(isDir(p) ? 'EISDIR' : 'ENOENT', p);
  const buf = content(p, f);
  const enc = typeof opts === 'string' ? opts : opts?.encoding;
  return enc ? buf.toString(enc) : Buffer.from(buf);
}

export function writeFileSync(p, data, opts) {
  p = norm(p);
  const enc = typeof opts === 'string' ? opts : opts?.encoding;
  const buf = typeof data === 'string' ? Buffer.from(data, enc || 'utf8') : Buffer.from(data.buffer ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : data);
  files.set(p, { data: buf, size: buf.length, mtime: Date.now() });
  // Taste writes a temporary file and renames it: only the final name is stored.
  if (!p.includes('.tmp-')) hooksOf(p).write(p, buf);
}

export function appendFileSync(p, data) {
  const old = existsSync(p) ? readFileSync(p) : Buffer.alloc(0);
  writeFileSync(p, Buffer.concat([old, Buffer.from(data)]));
}

export function mkdirSync(p) {
  p = norm(p);
  for (let d = p; d !== '/'; d = path.posix.dirname(d)) dirs.add(d);
}

export function readdirSync(p, opts) {
  p = norm(p);
  if (!isDir(p)) throw fail(files.has(p) ? 'ENOTDIR' : 'ENOENT', p);
  const pre = p === '/' ? '/' : p + '/';
  const seen = new Map();
  for (const k of [...files.keys(), ...dirs]) {
    if (!k.startsWith(pre) || k === p) continue;
    const [name, ...rest] = k.slice(pre.length).split('/');
    if (name) seen.set(name, seen.get(name) || rest.length > 0 || dirs.has(k));
  }
  const names = [...seen.keys()].sort();
  if (!opts?.withFileTypes) return names;
  return names.map((name) => {
    const dir = seen.get(name) && !files.has(pre + name);
    return { name, parentPath: p, path: p, isFile: () => !dir, isDirectory: () => dir, isSymbolicLink: () => false };
  });
}

function under(p) {
  const pre = p + '/';
  return [...files.keys()].filter((k) => k === p || k.startsWith(pre));
}

export function rmSync(p, opts = {}) {
  p = norm(p);
  const list = files.has(p) ? [p] : under(p);
  if (!list.length && !dirs.has(p)) {
    if (opts.force) return;
    throw fail('ENOENT', p);
  }
  if (!files.has(p) && list.length && !opts.recursive) throw fail('ENOTEMPTY', p);
  for (const k of list) {
    files.delete(k);
    hooksOf(k).remove(k);
  }
  for (const d of [...dirs]) if (d === p || d.startsWith(p + '/')) dirs.delete(d);
}
export const unlinkSync = (p) => rmSync(p);
export const rmdirSync = (p, opts) => rmSync(p, { ...opts, recursive: true });

export function renameSync(from, to) {
  from = norm(from);
  to = norm(to);
  if (files.has(from)) {
    const buf = content(from, files.get(from));
    files.delete(from);
    if (!from.includes('.tmp-')) hooksOf(from).remove(from);
    files.set(to, { data: buf, size: buf.length, mtime: Date.now() });
    hooksOf(to).write(to, buf);
    return;
  }
  const list = under(from);
  if (!list.length && !dirs.has(from)) throw fail('ENOENT', from);
  for (const k of list) renameSync(k, to + k.slice(from.length));
  mkdirSync(to);
  for (const d of [...dirs]) if (d === from || d.startsWith(from + '/')) dirs.delete(d);
}

export function copyFileSync(from, to) {
  writeFileSync(to, readFileSync(from));
}

export function cpSync(from, to) {
  from = norm(from);
  to = norm(to);
  if (files.has(from)) return copyFileSync(from, to);
  for (const k of under(from)) copyFileSync(k, to + k.slice(from.length));
  mkdirSync(to);
}

let temp = 0;
export const mkdtempSync = (prefix) => {
  const p = `${prefix}${++temp}`;
  mkdirSync(p);
  return p;
};

const fds = new Map();
let nextFd = 10;
export function openSync(p) {
  const buf = readFileSync(p);
  fds.set(++nextFd, buf);
  return nextFd;
}
export function readSync(fd, buf, offset, length, position) {
  const src = fds.get(fd);
  if (!src) throw fail('EBADF', String(fd));
  return src.copy(buf, offset, position || 0, (position || 0) + length);
}
export const closeSync = (fd) => void fds.delete(fd);

export function rm(p, opts, cb) {
  try {
    rmSync(p, opts);
    cb?.(null);
  } catch (e) {
    cb?.(e);
  }
}

// Nothing in the cloud watches files or streams them: the room serves bytes itself.
export const watch = () => ({ close() {}, on() {} });
export const createReadStream = () => {
  throw fail('ENOSYS', 'createReadStream');
};

export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 };

const fs = {
  existsSync, statSync, lstatSync, accessSync, realpathSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync,
  rmSync, unlinkSync, rmdirSync, renameSync, copyFileSync, cpSync, mkdtempSync, openSync, readSync, closeSync, rm, watch, createReadStream, constants,
};
export const promises = {};
export default fs;
