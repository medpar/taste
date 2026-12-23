import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import { mountDisk, peek } from './memfs.js';

/**
 * A room's files in the Durable Object's SQLite, read and written with as few
 * rows as they can be: Cloudflare's free plan counts rows (5 million read and
 * 100,000 written a day, for every object of the account together), and a
 * room is woken many times a day.
 *
 * `files` (one row a file) and `chunks` (their bytes) are the truth. `blobs`
 * holds what is made from them, each in a row or a few, so a room that wakes
 * reads those instead of a row a file:
 *
 * - `index`: every file's path, size, time and sha. A trigger drops it with
 *   any change to `files`, whichever version of this code made it, so it is
 *   either right or not there.
 * - `state` and `summary`: what the canvas and the front page asked last
 *   (`keep`), dropped by the same trigger.
 * - `text`: the bytes of the small text files a cold room needs to draw the
 *   canvas, each good only while its sha is the one in the index.
 */

const CHUNK = 1 << 20;
const PACK_FILE = 128 << 10; // bigger files stay out of the pack
const PACK_ALL = 12 << 20;
const REPACK = 64; // small files missing from the pack before it is made again
const KEEP_EVERY = 30e3; // while files keep changing, what is made from them is stored this often

const TABLES = `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, size INTEGER, mtime REAL, sha TEXT);
  CREATE TABLE IF NOT EXISTS chunks (path TEXT, i INTEGER, data BLOB, PRIMARY KEY (path, i));
  CREATE TABLE IF NOT EXISTS blobs (k TEXT, i INTEGER, data BLOB, PRIMARY KEY (k, i)) WITHOUT ROWID;
  ${['INSERT', 'UPDATE', 'DELETE'].map((on) => `CREATE TRIGGER IF NOT EXISTS stale_${on.toLowerCase()} AFTER ${on} ON files BEGIN DELETE FROM blobs WHERE k IN ('index', 'state', 'summary'); END;`).join('\n  ')}`;

export const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const chunksOf = (size) => Math.max(1, Math.ceil(size / CHUNK));
const packable = (rel, size) => size <= PACK_FILE && rel.startsWith('taste/') && !rel.startsWith('taste/.cache/') && /\.(html|jsx|tsx|js|ts|css|json|md|txt)$/i.test(rel);
const missing = (e) => /no such table/i.test(e?.message || '');

export class Store {
  /** `wrote(abs)` hears of every file written or removed; `version` names this deployment. */
  constructor(storage, repo, { wrote = () => {}, version = '' } = {}) {
    this.storage = storage;
    this.sql = storage.sql;
    this.repo = repo;
    this.wrote = wrote;
    this.version = version;
    this.read = 0; // rows, since this object woke
    this.written = 0;
    this.bytes = 0;
    this.index = null; // rel -> {size, mtime, sha}, once a file is asked for
    this.metas = new Map();
    this.kept = new Map(); // what `keep` made, while no file changes
    this.storedAt = new Map();
  }

  /** Runs one statement and counts its rows. A room never made has no tables, and nothing here makes them. */
  exec(q, ...args) {
    const c = this.sql.exec(q, ...args);
    const rows = c.toArray();
    this.read += c.rowsRead || 0;
    this.written += c.rowsWritten || 0;
    return rows;
  }
  ask(q, ...args) {
    try {
      return this.exec(q, ...args);
    } catch (e) {
      if (missing(e)) return [];
      throw e;
    }
  }

  create() {
    this.exec(TABLES);
  }

  /* ---------- small values ---------- */

  meta(k) {
    if (!this.metas.has(k)) this.metas.set(k, this.ask('SELECT v FROM meta WHERE k = ?', k)[0]?.v ?? null);
    const v = this.metas.get(k);
    return v === null ? null : JSON.parse(v);
  }
  setMeta(k, v) {
    const s = JSON.stringify(v);
    this.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, s);
    this.metas.set(k, s);
  }

  /* ---------- blobs ---------- */

  blob(k) {
    const rows = this.ask('SELECT data FROM blobs WHERE k = ? ORDER BY i', k);
    return rows.length ? Buffer.concat(rows.map((r) => Buffer.from(r.data))) : null;
  }
  setBlob(k, buf) {
    const n = chunksOf(buf.length);
    this.storage.transactionSync(() => {
      for (let i = 0; i < n; i++) this.exec('INSERT INTO blobs (k, i, data) VALUES (?, ?, ?) ON CONFLICT (k, i) DO UPDATE SET data = excluded.data', k, i, part(buf, i));
      this.exec('DELETE FROM blobs WHERE k = ? AND i >= ?', k, n);
    });
  }

  /* ---------- the index and the disk ---------- */

  rel(abs) {
    return abs.startsWith(this.repo + '/') ? abs.slice(this.repo.length + 1) : null;
  }
  sha(abs) {
    return this.index?.get(this.rel(abs) || '')?.sha || null;
  }

  /** Puts the room's files on the memory disk, the first time something needs one. */
  open() {
    if (this.index) return;
    const kept = this.blob('index');
    const list = kept ? JSON.parse(kept.toString('utf8')) : this.ask('SELECT path, size, mtime, sha FROM files').map((r) => [r.path, r.size, r.mtime, r.sha]);
    this.index = new Map(list.map(([rel, size, mtime, sha]) => [rel, { size, mtime, sha }]));
    this.bytes = list.reduce((n, f) => n + f[1], 0);
    mountDisk(
      this.repo,
      list.map(([rel, size, mtime]) => [`${this.repo}/${rel}`, size, mtime]),
      { load: (abs) => this.load(abs), write: (abs, buf, mtime) => this.write(abs, buf, mtime), remove: (abs) => this.remove(abs) },
    );
    if (!kept && list.length) {
      // A room from before there were blobs gets its table and triggers here.
      this.create();
      this.seal();
    }
  }

  /** Stores the index again after changes; the rest of the burst that is running goes in the same one. */
  unseal() {
    this.kept.clear();
    if (this.unsealed) return;
    this.unsealed = true;
    queueMicrotask(() => this.seal());
  }
  seal() {
    this.unsealed = false;
    if (!this.index) return;
    try {
      this.setBlob('index', Buffer.from(JSON.stringify([...this.index].map(([rel, f]) => [rel, f.size, f.mtime, f.sha]))));
    } catch (e) {
      // Left out, it is made again from `files` when the room next wakes.
      console.warn('The index was not stored:', e.message);
    }
  }

  load(abs) {
    const rel = this.rel(abs);
    const f = this.index.get(rel);
    const hit = f && packable(rel, f.size) && this.packed(rel, f.sha);
    if (hit) return hit;
    return Buffer.concat(this.exec('SELECT data FROM chunks WHERE path = ? ORDER BY i', rel).map((r) => Buffer.from(r.data)));
  }

  write(abs, buf, mtime = Date.now()) {
    const rel = this.rel(abs);
    if (!rel) return;
    const old = this.index.get(rel);
    const sha = sha1(buf);
    const n = chunksOf(buf.length);
    this.storage.transactionSync(() => {
      if (old?.sha !== sha) {
        for (let i = 0; i < n; i++) this.exec('INSERT INTO chunks (path, i, data) VALUES (?, ?, ?) ON CONFLICT (path, i) DO UPDATE SET data = excluded.data', rel, i, part(buf, i));
        if (old && chunksOf(old.size) > n) this.exec('DELETE FROM chunks WHERE path = ? AND i >= ?', rel, n);
      }
      this.exec('INSERT INTO files (path, size, mtime, sha) VALUES (?, ?, ?, ?) ON CONFLICT (path) DO UPDATE SET size = excluded.size, mtime = excluded.mtime, sha = excluded.sha', rel, buf.length, mtime, sha);
    });
    this.bytes += buf.length - (old?.size || 0);
    this.index.set(rel, { size: buf.length, mtime, sha });
    this.unseal();
    this.wrote(abs);
  }

  remove(abs) {
    const rel = this.rel(abs);
    if (!rel) return;
    this.storage.transactionSync(() => {
      this.exec('DELETE FROM chunks WHERE path = ?', rel);
      this.exec('DELETE FROM files WHERE path = ?', rel);
    });
    this.bytes -= this.index.get(rel)?.size || 0;
    this.index.delete(rel);
    this.unseal();
    this.wrote(abs);
  }

  /** Forgets the room for good: its rows, its tables and its disk. */
  async destroy() {
    await this.storage.deleteAll();
    this.metas.clear();
    this.index = null;
    this.pack = undefined;
    this.bytes = 0;
    this.kept.clear();
    mountDisk(this.repo, [], { load: () => null, write: () => {}, remove: () => {} });
  }

  /* ---------- the pack of small text files ---------- */

  packed(rel, sha) {
    if (this.pack === undefined) this.pack = unpack(this.blob('text'));
    const hit = this.pack.get(rel);
    return hit && hit.sha === sha ? hit.data : null;
  }

  /** Packs the small files that are in memory, when many of them are not in the pack yet, so the next cold room does not read them one by one. */
  repack() {
    const list = [];
    let all = 0;
    let fresh = 0;
    for (const [rel, f] of this.index) {
      if (!packable(rel, f.size) || all + f.size > PACK_ALL) continue;
      const old = this.packed(rel, f.sha);
      const data = old || peek(`${this.repo}/${rel}`);
      if (!data) continue;
      if (!old) fresh++;
      all += data.length;
      list.push([rel, f.sha, data]);
    }
    if (fresh < REPACK) return;
    const head = Buffer.from(JSON.stringify(list.map(([rel, sha, data]) => [rel, sha, data.length])));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(head.length);
    const buf = Buffer.concat([size, head, ...list.map((x) => x[2])]);
    this.setBlob('text', buf);
    this.pack = unpack(buf);
  }

  /* ---------- what is made from the files ---------- */

  /**
   * `make()`'s text for `k`, made again only after a file changed or a new
   * version was deployed: `{text, etag}`, or null when it has none yet.
   */
  keep(k, make) {
    const held = this.kept.get(k);
    if (held) return held;
    const mark = this.version && Buffer.from(this.version + '\n');
    const stored = mark ? this.blob(k) : null;
    let text = stored?.subarray(0, mark.length).equals(mark) ? stored.subarray(mark.length).toString('utf8') : null;
    if (text === null) {
      text = make();
      if (text == null) return null;
      this.repack();
      if (mark && Date.now() - (this.storedAt.get(k) || 0) > KEEP_EVERY) {
        this.setBlob(k, Buffer.concat([mark, Buffer.from(text)]));
        this.storedAt.set(k, Date.now());
      }
    }
    const out = { text, etag: sha1(text).slice(0, 14) };
    this.kept.set(k, out);
    return out;
  }
}

/** Bytes `i` of a buffer cut in rows, as an ArrayBuffer of their own. */
function part(buf, i) {
  const p = buf.subarray(i * CHUNK, (i + 1) * CHUNK);
  return p.buffer.slice(p.byteOffset, p.byteOffset + p.length);
}

function unpack(buf) {
  const out = new Map();
  if (!buf) return out;
  const head = buf.readUInt32LE(0);
  let at = 4 + head;
  for (const [rel, sha, size] of JSON.parse(buf.subarray(4, at).toString('utf8'))) out.set(rel, { sha, data: buf.subarray(at, (at += size)) });
  return out;
}
