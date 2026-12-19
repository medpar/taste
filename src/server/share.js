import fs from 'node:fs';
import path from 'node:path';
import { listComments } from '../core/comments.js';
import { createRoom, deleteFile, getFile, links, manifest, newKeys, putFile, removeRoom, socketUrl, uploaded } from '../core/relay.js';
import { fileSha, isComment, isScreen, isSynced, mergeComment, plan, readCloud, readShare, syncedFiles, writeCloud, writeShare } from '../core/share.js';
import { keepVersion } from '../core/versions.js';
import { sha1, writeFile } from '../core/util.js';
import { readJson } from './respond.js';
import { jsxScreens, pushAssets, putAsset } from './uploads.js';

const posix = (p) => p.split(path.sep).join('/');
const FORWARD = new Set(['working', 'agent', 'focus']);

/**
 * The owner's side of a shared project. While the canvas runs it keeps the
 * cloud copy and the files here in step: what changes here goes up as it is
 * written, what people change there comes down when the room says so, and
 * on every (re)connection both sides are compared file by file. It also
 * uploads what the cloud cannot make (JSX bundles, thumbnails, stylesheets)
 * and tells the room what the agent is doing.
 */
export class Host {
  constructor(ctx) {
    this.ctx = ctx;
    this.share = readShare(ctx.project.repo);
    this.status = 'off';
    this.error = null;
    this.ws = null;
    this.retry = 0;
    this.queue = new Set();
    this.snaps = new Set();
    this.extra = new Set(); // thumbnails just taken
    this.assetsDirty = false;
    this.chain = Promise.resolve();
  }

  get repo() {
    return this.ctx.project.repo;
  }
  abs(rel) {
    return path.join(this.repo, ...rel.split('/'));
  }
  save() {
    if (this.share) writeShare(this.repo, this.share);
  }
  /** Runs one sync step after the others, never two at once. */
  run(fn) {
    this.chain = this.chain.then(fn).catch((e) => this.fail(e));
    return this.chain;
  }

  info() {
    const cloud = readCloud();
    const s = this.share;
    return { relay: cloud.relay, hasKey: !!cloud.key, name: cloud.name, shared: !!s, status: this.status, error: this.error, links: s ? links(s) : null, presence: s ? socketUrl(s) : null, syncedAt: this.syncedAt || null };
  }
  tell() {
    this.ctx.emit({ type: 'share', share: this.info() });
  }

  start() {
    if (!this.share) return;
    this.closed = false;
    this.connect();
  }

  connect() {
    if (this.closed || !this.share) return;
    this.status = 'syncing';
    this.tell();
    this.run(async () => {
      await this.syncAll();
      this.open();
    });
  }

  fail(e) {
    this.status = this.closed ? 'off' : 'offline';
    this.error = e.message;
    this.tell();
    this.later();
  }
  later() {
    if (this.closed) return;
    clearTimeout(this.again);
    this.again = setTimeout(() => this.connect(), Math.min(60000, 2000 * 2 ** Math.min(this.retry++, 5)));
  }

  open() {
    const ws = new WebSocket(socketUrl(this.share, true));
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.status = 'live';
      this.error = null;
      this.tell();
      this.send({ type: 'working', ids: [...(this.ctx.working?.keys() || [])] });
    };
    ws.onmessage = (e) => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === 'files') this.run(() => this.pull(m.files || []));
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closed) return;
      this.status = 'offline';
      this.tell();
      this.later();
    };
    ws.onerror = () => {};
  }

  send(evt) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'event', evt }));
  }

  /* ---------- both ways ---------- */

  async syncAll() {
    const share = this.share;
    const cloud = (await manifest(share)).files;
    const local = {};
    for (const [rel, abs] of syncedFiles(this.ctx.project)) local[rel] = fileSha(abs);
    const there = Object.fromEntries(Object.entries(cloud).filter(([rel]) => isSynced(rel)));
    const p = plan(local, there, share.base);
    let n = 0;
    for (const rel of p.push) n += await this.put(rel);
    for (const rel of p.removeThere) n += await this.put(rel);
    for (const rel of p.pull) await this.take(rel);
    for (const rel of p.removeHere) this.drop(rel);
    for (const rel of p.conflicts) n += await this.resolve(rel, await getFile(share, rel));
    for (const rel of Object.keys(share.base)) if (!(rel in local) && !(rel in there)) delete share.base[rel];
    share.assets = Object.fromEntries(Object.entries(cloud).filter(([rel]) => !isSynced(rel)));
    n += await pushAssets(this, null);
    if (n) await uploaded(share);
    this.syncedAt = Date.now();
    this.save();
  }

  /** Sends a file as it is here, or its removal. Returns 1 when something went up. */
  async put(rel) {
    let buf = null;
    try {
      buf = fs.readFileSync(this.abs(rel));
    } catch {}
    const sha = buf ? sha1(buf) : null;
    if ((this.share.base[rel] ?? null) === sha && buf) return 0;
    if (buf) await putFile(this.share, rel, buf);
    else await deleteFile(this.share, rel);
    if (sha) this.share.base[rel] = sha;
    else delete this.share.base[rel];
    return 1;
  }

  /** Brings a file down from the cloud copy, unless it also changed here: then both are kept. */
  async take(rel, theirs) {
    theirs ??= await getFile(this.share, rel);
    const abs = this.abs(rel);
    const mine = fs.existsSync(abs) ? fileSha(abs) : null;
    if (mine !== (this.share.base[rel] ?? null)) return this.resolve(rel, theirs);
    if (!theirs) return void this.drop(rel);
    if (mine !== sha1(theirs)) writeFile(abs, theirs);
    this.share.base[rel] = sha1(theirs);
  }

  drop(rel) {
    fs.rmSync(this.abs(rel), { force: true });
    delete this.share.base[rel];
  }

  /**
   * A file changed here and there. A comment is merged; two comments that took
   * one number keep both, the cloud's under the next free number. Anything
   * else keeps the copy here, and a screen keeps the cloud's in its history.
   */
  async resolve(rel, theirs) {
    const abs = this.abs(rel);
    const here = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    if (!here && !theirs) return void delete this.share.base[rel];
    if (!here) return void (writeFile(abs, theirs), (this.share.base[rel] = sha1(theirs)));
    if (theirs && isComment(rel)) {
      const a = JSON.parse(here.toString('utf8'));
      const b = JSON.parse(theirs.toString('utf8'));
      const merged = mergeComment(a, b);
      if (merged) {
        writeFile(abs, JSON.stringify(merged, null, 2) + '\n');
        return this.put(rel);
      }
      const n = listComments(this.ctx.project).reduce((m, c) => Math.max(m, c.n), 0) + 1;
      const moved = `taste/comments/c${n}.json`;
      writeFile(this.abs(moved), JSON.stringify({ ...b, id: `c${n}`, n }, null, 2) + '\n');
      delete this.share.base[rel];
      return (await this.put(rel)) + (await this.put(moved));
    }
    if (theirs && isScreen(rel)) {
      const [, , page, file] = rel.split('/');
      keepVersion(this.ctx.project, `${page}/${file}`, theirs.toString('utf8'));
    }
    delete this.share.base[rel];
    return this.put(rel);
  }

  async pull(files) {
    for (const rel of files) if (isSynced(rel)) await this.take(rel);
    this.save();
  }

  /* ---------- live changes here ---------- */

  /** Files the watcher saw change, by absolute path. */
  changed(names) {
    if (!this.share) return;
    for (const abs of names) {
      const rel = posix(path.relative(this.repo, abs));
      if (isSynced(rel)) this.queue.add(rel);
    }
    this.soon();
  }

  /** Canvas events: the agent's work goes to the room; thumbnails and rebuilt screens go up. */
  event(evt) {
    if (!this.share) return;
    if (FORWARD.has(evt.type)) this.send(evt);
    if (evt.type === 'shot' && evt.id) this.extra.add(this.ctx.shooter.file(evt.id));
    if (evt.type === 'change' && evt.frames) {
      if (evt.frames === 'all') this.assetsDirty = true;
      for (const id of evt.frames === 'all' ? jsxScreens(this.ctx.project) : evt.frames) if (/\.(jsx|tsx)$/.test(id)) this.snaps.add(id);
    }
    if (evt.type === 'shot' || evt.type === 'change') this.soon();
  }

  soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.status === 'live' && this.run(() => this.flush()), 250);
  }

  async flush() {
    const list = [...this.queue];
    this.queue.clear();
    let n = 0;
    for (const rel of list) {
      if (isComment(rel)) {
        // Someone may have replied in the cloud meanwhile: merge rather than overwrite.
        const theirs = await getFile(this.share, rel);
        if (theirs && sha1(theirs) !== (this.share.base[rel] ?? null)) {
          n += (await this.resolve(rel, theirs)) || 0;
          continue;
        }
      }
      n += await this.put(rel);
    }
    const snaps = [...this.snaps];
    this.snaps.clear();
    const extra = [...this.extra];
    this.extra.clear();
    for (const abs of extra) if (fs.existsSync(abs)) n += await putAsset(this, posix(path.relative(this.repo, abs)), fs.readFileSync(abs));
    n += await pushAssets(this, this.assetsDirty ? null : snaps, !this.assetsDirty);
    this.assetsDirty = false;
    if (n) await uploaded(this.share);
    this.save();
  }

  /* ---------- start and stop ---------- */

  async begin(name) {
    const cloud = readCloud();
    if (name != null) writeCloud({ name });
    this.share = await createRoom({ ...cloud, name: name ?? cloud.name }, this.ctx.project.name);
    this.save();
    this.start();
  }

  async end() {
    const share = this.share;
    this.stop();
    this.share = null;
    writeShare(this.repo, null);
    this.status = 'off';
    this.error = null;
    if (share) await removeRoom(share).catch((e) => (this.error = `The cloud copy stays until the relay answers: ${e.message}`));
    this.tell();
  }

  async renew(roles) {
    this.share = await newKeys(this.share, roles);
    this.save();
    this.tell();
  }

  stop() {
    this.closed = true;
    clearTimeout(this.again);
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {}
  }
}

/** The canvas's Share dialog. Only this machine reaches these. */
export const shareRoutes = {
  'GET /api/share': (ctx) => ctx.host.info(),
  'POST /api/share': async (ctx, req) => {
    const b = await readJson(req);
    writeCloud({ relay: b.relay, key: b.key, name: b.name });
    if (!ctx.host.share) await ctx.host.begin(b.name);
    return ctx.host.info();
  },
  'PATCH /api/share': async (ctx, req) => {
    const b = await readJson(req);
    if (typeof b.name === 'string') writeCloud({ name: b.name });
    if (Array.isArray(b.renew) && ctx.host.share) await ctx.host.renew(b.renew.filter((r) => r === 'edit' || r === 'comment'));
    return ctx.host.info();
  },
  'DELETE /api/share': async (ctx) => {
    await ctx.host.end();
    return ctx.host.info();
  },
};
