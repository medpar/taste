import { Buffer } from 'node:buffer';
import path from 'node:path';

/**
 * The disk a shared project lives on in the cloud: the synchronous part of
 * `node:fs` that Taste's core uses, over files kept in memory and written
 * through to the Durable Object's storage. The Worker's bundle aliases
 * `node:fs` to this module, so the core runs unchanged.
 *
 * Directories are indexed in `dirChildren` for O(1) `isDir` and O(children)
 * `readdirSync`, each file carries a monotonic `ino` so Taste's stat caches
 * stay active, and loaded binary buffers are evicted LRU to stay well within
 * the Worker's 128 MB isolate memory limit.
 */

const files = new Map(); // abs path -> { data: Buffer | null, size, mtime, ino }
const dirChildren = new Map([['/', new Set()]]); // dir path -> Set<child basename>
const explicitDirs = new Set(['/']);
const mounts = new Map(); // prefix -> { load, write, remove }

let nextIno = 1;
const loadedData = new Map(); // abs path -> bytes currently held in f.data
let loadedBytes = 0;
const MAX_LOADED_BYTES = 32 << 20; // 32 MB cap on cached buffers backed by storage

const none = { load: () => null, write: () => {}, remove: () => {} };
const hooksOf = (p) => {
  for (const [prefix, h] of mounts) if (p.startsWith(prefix + '/')) return h;
  return none;
};

const norm = (p) => path.posix.resolve('/', String(p));
const fail = (code, p) => Object.assign(new Error(`${code}: ${p}`), { code, path: p });

function linkDir(d) {
  if (dirChildren.has(d)) return;
  dirChildren.set(d, new Set());
  if (d === '/') return;
  const parent = path.posix.dirname(d);
  const name = path.posix.basename(d);
  linkDir(parent);
  dirChildren.get(parent).add(name);
}

function pruneDir(d) {
  let cur = d;
  while (cur !== '/') {
    const kids = dirChildren.get(cur);
    if (!kids || kids.size > 0 || explicitDirs.has(cur)) break;
    dirChildren.delete(cur);
    const parent = path.posix.dirname(cur);
    dirChildren.get(parent)?.delete(path.posix.basename(cur));
    cur = parent;
  }
}

function untrackData(p) {
  const bytes = loadedData.get(p);
  if (bytes !== undefined) {
    loadedBytes -= bytes;
    loadedData.delete(p);
  }
}

function trackData(p, f) {
  if (!f.data || p.includes('.tmp-') || hooksOf(p) === none) return;
  untrackData(p);
  loadedData.set(p, f.data.length);
  loadedBytes += f.data.length;
  if (loadedBytes > MAX_LOADED_BYTES) {
    for (const [k, bytes] of loadedData) {
      if (loadedBytes <= MAX_LOADED_BYTES) break;
      if (k === p) continue;
      loadedData.delete(k);
      loadedBytes -= bytes;
      const entry = files.get(k);
      if (entry) entry.data = null;
    }
  }
}

function setFile(p, entry) {
  const existed = files.has(p);
  untrackData(p);
  files.set(p, entry);
  if (!existed) {
    const parent = path.posix.dirname(p);
    linkDir(parent);
    dirChildren.get(parent).add(path.posix.basename(p));
  }
  trackData(p, entry);
}

function delFile(p) {
  if (!files.delete(p)) return false;
  untrackData(p);
  const parent = path.posix.dirname(p);
  if (!dirChildren.has(p)) dirChildren.get(parent)?.delete(path.posix.basename(p));
  pruneDir(parent);
  return true;
}

function collectUnder(p, outFiles = [], outDirs = []) {
  if (files.has(p)) {
    outFiles.push(p);
    return { outFiles, outDirs };
  }
  const kids = dirChildren.get(p);
  if (!kids) return { outFiles, outDirs };
  outDirs.push(p);
  const pre = p === '/' ? '/' : p + '/';
  for (const name of kids) {
    const child = pre + name;
    if (files.has(child)) outFiles.push(child);
    if (dirChildren.has(child)) collectUnder(child, outFiles, outDirs);
  }
  return { outFiles, outDirs };
}

/**
 * Gives a room its part of the disk, `prefix`, filled from storage, and says
 * where its writes go. Several rooms can share one isolate, each under its own
 * prefix. `list` is [path, size, mtime][], with paths inside the prefix.
 */
export function mountDisk(prefix, list, hooks) {
  prefix = norm(prefix);
  const { outFiles, outDirs } = collectUnder(prefix);
  for (const k of outFiles) delFile(k);
  for (const d of outDirs) explicitDirs.delete(d);
  for (let i = outDirs.length - 1; i >= 0; i--) pruneDir(outDirs[i]);
  mounts.set(prefix, hooks);
  mkdirSync(prefix);
  for (const [p, size, mtime] of list) setFile(norm(p), { data: null, size, mtime, ino: ++nextIno });
}

/** Writes a file without telling the hooks: for what storage already holds. */
export function putQuiet(p, data, mtime = Date.now()) {
  const buf = Buffer.from(data);
  setFile(norm(p), { data: buf, size: buf.length, mtime, ino: ++nextIno });
}

export const diskFiles = (prefix) => collectUnder(norm(prefix)).outFiles;

/** The bytes of a file if they are in memory, without reading storage. */
export const peek = (p) => files.get(norm(p))?.data || null;

const isDir = (p) => dirChildren.has(p);
function content(p, f) {
  if (f.data) {
    // Touch in LRU order when backed by storage.
    if (loadedData.has(p)) {
      const b = loadedData.get(p);
      loadedData.delete(p);
      loadedData.set(p, b);
    }
    return f.data;
  }
  f.data = Buffer.from(hooksOf(p).load(p) || new Uint8Array(0));
  trackData(p, f);
  return f.data;
}

const stats = (file, f) => ({
  isFile: () => file,
  isDirectory: () => !file,
  isSymbolicLink: () => false,
  ino: f ? f.ino : 0,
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
  const mtime = Date.now();
  // Stored first: when that fails, the disk still says what storage holds.
  // Taste writes a temporary file and renames it: only the final name is stored.
  if (!p.includes('.tmp-')) hooksOf(p).write(p, buf, mtime);
  setFile(p, { data: buf, size: buf.length, mtime, ino: ++nextIno });
}

export function appendFileSync(p, data) {
  const old = existsSync(p) ? readFileSync(p) : Buffer.alloc(0);
  writeFileSync(p, Buffer.concat([old, Buffer.from(data)]));
}

export function mkdirSync(p) {
  p = norm(p);
  linkDir(p);
  for (let d = p; d !== '/'; d = path.posix.dirname(d)) explicitDirs.add(d);
}

export function readdirSync(p, opts) {
  p = norm(p);
  const kids = dirChildren.get(p);
  if (!kids) throw fail(files.has(p) ? 'ENOTDIR' : 'ENOENT', p);
  const names = [...kids].sort();
  if (!opts?.withFileTypes) return names;
  const pre = p === '/' ? '/' : p + '/';
  return names.map((name) => {
    const dir = dirChildren.has(pre + name) && !files.has(pre + name);
    return { name, parentPath: p, path: p, isFile: () => !dir, isDirectory: () => dir, isSymbolicLink: () => false };
  });
}

export function rmSync(p, opts = {}) {
  p = norm(p);
  if (files.has(p)) {
    hooksOf(p).remove(p);
    delFile(p);
    return;
  }
  if (!dirChildren.has(p)) {
    if (opts.force) return;
    throw fail('ENOENT', p);
  }
  const { outFiles, outDirs } = collectUnder(p);
  if (outFiles.length && !opts.recursive) throw fail('ENOTEMPTY', p);
  for (const k of outFiles) {
    hooksOf(k).remove(k);
    delFile(k);
  }
  for (const d of outDirs) explicitDirs.delete(d);
  for (let i = outDirs.length - 1; i >= 0; i--) pruneDir(outDirs[i]);
}
export const unlinkSync = (p) => rmSync(p);
export const rmdirSync = (p, opts) => rmSync(p, { ...opts, recursive: true });

export function renameSync(from, to) {
  from = norm(from);
  to = norm(to);
  if (files.has(from)) {
    const buf = content(from, files.get(from));
    const mtime = Date.now();
    hooksOf(to).write(to, buf, mtime);
    if (!from.includes('.tmp-')) hooksOf(from).remove(from);
    delFile(from);
    setFile(to, { data: buf, size: buf.length, mtime, ino: ++nextIno });
    return;
  }
  if (!dirChildren.has(from)) throw fail('ENOENT', from);
  const { outFiles, outDirs } = collectUnder(from);
  for (const k of outFiles) renameSync(k, to + k.slice(from.length));
  mkdirSync(to);
  for (const d of outDirs) explicitDirs.delete(d);
  for (let i = outDirs.length - 1; i >= 0; i--) pruneDir(outDirs[i]);
}

export function copyFileSync(from, to) {
  writeFileSync(to, readFileSync(from));
}

export function cpSync(from, to) {
  from = norm(from);
  to = norm(to);
  if (files.has(from)) return copyFileSync(from, to);
  for (const k of collectUnder(from).outFiles) copyFileSync(k, to + k.slice(from.length));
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
