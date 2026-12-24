import fs from 'node:fs';
import path from 'node:path';
import { createRoom, getAccess, getFile, links, newKeys, removeRoom, setAccess, socketUrl } from '../core/relay.js';
import { agentName } from '../agents/run.js';
import { agentState } from '../core/handoff.js';
import { forOthers } from '../core/sessions.js';
import { copiesOn, publicAccount, readAccount } from '../core/account.js';
import { fileSha, isSynced, plan, readCloud, readShare, syncedFiles, writeCloud, writeShare } from '../core/share.js';
import { Channel } from './channel.js';
import { drop, resolve, take, upload } from './share-files.js';
import { changedAssets, jsxScreens, leftovers } from './uploads.js';

const posix = (p) => p.split(path.sep).join('/');
const FORWARD = new Set(['working', 'focus']);
// Writes that land together (an agent's burst, a batch of thumbnails) go up together.
const GATHER = 120;

/**
 * The owner's side of a project's cloud copy: a project shared with people,
 * or the private copy Taste keeps of every project when you ask it to. It
 * keeps the cloud copy and the files here in step: what changes here goes up
 * as it is written, over the room's socket, and what people change there
 * comes down the same way; on every (re)connection both sides are compared
 * file by file. It also uploads what the cloud cannot make (JSX bundles,
 * thumbnails, stylesheets) and tells the room what the agent is doing.
 *
 * A canvas runs one for its project; the background sync (sync.js) runs one
 * for every project no canvas has open.
 */
export class Host {
  constructor(ctx) {
    this.ctx = ctx;
    this.share = readShare(ctx.project.repo);
    this.status = 'off';
    this.error = null;
    this.ch = null;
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
  /** Where this computer serves the project's frames, to take JSX snapshots from. */
  frameBase() {
    return this.ctx.url || this.ctx.frameBase?.() || null;
  }

  info() {
    const cloud = readCloud();
    const account = publicAccount();
    const s = this.share;
    const shared = !!s && !s.private;
    return {
      relay: s?.relay || account?.relay || cloud.relay,
      hasKey: !!cloud.key,
      account,
      name: account?.name || cloud.name,
      shared,
      copy: !!s?.private,
      status: this.status,
      error: this.error,
      links: shared ? links(s) : null,
      copyUrl: s?.private ? links(s).edit : null,
      presence: shared ? socketUrl(s) : null,
      syncedAt: this.syncedAt || null,
    };
  }
  tell() {
    this.ctx.emit({ type: 'share', share: this.info() });
    this.ctx.onStatus?.(this);
  }

  /** Starts keeping the cloud copy; a project without one gets its private copy when Taste keeps them. */
  start() {
    this.closed = false;
    if (!this.share && copiesOn()) return this.run(() => this.makeCopy());
    if (this.share) this.connect();
  }

  async makeCopy() {
    if (this.share || this.closed) return;
    const account = readAccount();
    this.share = await createRoom(readCloud(), this.ctx.project.name, account, { private: true });
    this.save();
    this.connect();
  }

  connect() {
    if (this.closed || !this.share) return;
    // Cloud copies were turned off: the private copy is gone, or about to be.
    if (this.share.private && !copiesOn()) {
      this.share = null;
      this.status = 'off';
      return this.tell();
    }
    this.status = 'syncing';
    this.tell();
    this.ch?.close();
    const ch = (this.ch = new Channel(socketUrl(this.share, true), {
      open: () => {
        this.run(async () => {
          if (this.ch !== ch) return;
          await this.syncAll();
          // Only a connection that lasts counts as a good one: one that ends right after each sync is asked for less and less.
          clearTimeout(this.steady);
          this.steady = setTimeout(() => this.ch === ch && (this.retry = 0), 30000);
          this.steady.unref?.();
          this.status = 'live';
          this.error = null;
          this.tell();
          this.send({ type: 'working', ids: [...(this.ctx.working?.keys() || [])] });
          this.agentWas = '';
          this.tellAgents();
          if (this.queue.size || this.snaps.size || this.extra.size) this.soon();
        });
      },
      files: (m) => this.run(() => this.pull(m.files || [], m.data || {})),
      closed: (reason) => {
        if (this.ch !== ch) return;
        this.ch = null;
        if (this.closed) return;
        this.status = 'offline';
        this.error = /closed/i.test(reason) ? null : reason;
        this.tell();
        this.later();
      },
    }));
  }

  fail(e) {
    if (this.closed) return;
    this.status = 'offline';
    this.error = e.message;
    this.tell();
    this.ch?.close();
    this.ch = null;
    this.later();
  }
  later() {
    if (this.closed) return;
    clearTimeout(this.again);
    // Soon after a drop, then less and less often while the relay stays away.
    this.again = setTimeout(() => (this.share ? this.connect() : this.start()), Math.min(60000, 500 * 2 ** Math.min(this.retry++, 7)) * (0.75 + Math.random() / 2));
    this.again.unref?.();
  }

  send(evt) {
    this.ch?.send({ t: 'event', evt });
  }

  /* ---------- both ways ---------- */

  async syncAll() {
    const share = this.share;
    const { files: cloud, about } = await this.ch.manifest();
    const local = {};
    for (const [rel, abs] of syncedFiles(this.ctx.project)) local[rel] = fileSha(abs);
    const there = Object.fromEntries(Object.entries(cloud).filter(([rel]) => isSynced(rel)));
    const p = plan(local, there, share.base);
    // Pull changed files concurrently (up to 4) instead of serially over the network.
    if (p.pull.length) {
      let next = 0;
      const worker = async () => {
        while (next < p.pull.length) await take(this, p.pull[next++]);
      };
      await Promise.all(Array.from({ length: Math.min(4, p.pull.length) }, worker));
    }
    for (const rel of p.removeHere) drop(this, rel);
    for (const rel of p.conflicts) await resolve(this, rel, await getFile(share, rel));
    for (const rel of Object.keys(share.base)) if (!(rel in local) && !(rel in there)) delete share.base[rel];
    share.assets = Object.fromEntries(Object.entries(cloud).filter(([rel]) => !isSynced(rel)));
    await upload(this, [...p.push, ...p.removeThere], await changedAssets(this, null));
    const old = leftovers(this.ctx.project, share.assets);
    if (old.length) await this.ch.put(old.map((rel) => ({ path: rel, data: null })));
    for (const rel of old) delete share.assets[rel];
    const name = this.ctx.project.name;
    if (name && about?.name !== name) this.ch.send({ t: 'name', name });
    this.syncedAt = Date.now();
    this.save();
  }

  /** Files people changed there; the small ones come with their bytes (base64, null when removed). */
  async pull(files, data) {
    let any = false;
    for (const rel of files) {
      if (!isSynced(rel)) continue;
      any = true;
      await take(this, rel, rel in data ? (data[rel] == null ? null : Buffer.from(data[rel], 'base64')) : undefined);
    }
    if (any) this.save();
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
    if (evt.type === 'agent' || evt.type === 'task') this.tellAgents();
    if (evt.type === 'shot' && evt.id) this.extra.add(this.ctx.shooter.file(evt.id));
    if (evt.type === 'change' && evt.frames) {
      if (evt.frames === 'all') this.assetsDirty = true;
      for (const id of evt.frames === 'all' ? jsxScreens(this.ctx.project) : evt.frames) if (/\.(jsx|tsx)$/.test(id)) this.snaps.add(id);
    }
    if (evt.type === 'shot' || evt.type === 'change') this.soon();
  }

  /** Which agents work, and on which screens: told when that changes, not at every step they take. */
  tellAgents() {
    if (this.telling || !this.ch) return;
    this.telling = setTimeout(() => {
      this.telling = null;
      if (!this.ch?.live) return;
      const tasks = (this.ctx.runner?.list() || []).filter((t) => t.status === 'running').map((t) => ({ ...t, agent: agentName(t.agent) }));
      const agent = forOthers(agentState(this.ctx.project), tasks);
      const now = JSON.stringify(agent);
      if (now === this.agentWas) return;
      this.agentWas = now;
      this.send({ type: 'agent', agent });
    }, 500);
    this.telling.unref?.();
  }

  /** Sends what changed after a moment. While the socket is down it waits: the comparison on reconnecting covers it. */
  soon() {
    if (this.timer || this.status !== 'live') return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.status === 'live') this.run(() => this.flush());
    }, GATHER);
  }

  async flush() {
    if (!this.ch?.live) return;
    const list = [...this.queue];
    this.queue.clear();
    const snaps = [...this.snaps];
    this.snaps.clear();
    const extra = [...this.extra];
    this.extra.clear();
    const dirty = this.assetsDirty;
    this.assetsDirty = false;
    const assets = [];
    for (const abs of extra) {
      if (!fs.existsSync(abs)) continue;
      const rel = posix(path.relative(this.repo, abs));
      const sha = fileSha(abs);
      if (this.share.assets[rel] !== sha) assets.push({ path: rel, data: fs.readFileSync(abs), sha });
    }
    if (dirty || snaps.length) assets.push(...(await changedAssets(this, dirty ? null : snaps, !dirty)));
    const sent = await upload(this, list, assets);
    if (sent > 0) this.save();
  }

  /* ---------- start and stop ---------- */

  /** Shares the project: its private copy opens up, or a new room, as the signed-in account or through the relay's key. */
  async begin(name) {
    const cloud = readCloud();
    if (name != null) writeCloud({ name });
    if (this.share?.private) {
      delete this.share.private;
      this.save();
      return this.tell();
    }
    this.share = await createRoom({ ...cloud, name: name ?? cloud.name }, this.ctx.project.name, readAccount());
    this.save();
    this.start();
  }

  /** Stops sharing: with private copies on, the copy stays and only you can open it again; otherwise it goes. */
  async end() {
    const share = this.share;
    if (share && copiesOn() && share.relay === readAccount()?.relay) {
      const { members = [] } = await getAccess(share).catch(() => ({}));
      await setAccess(share, { mode: 'invited', remove: members.map((m) => m.email) });
      this.share = { ...(await newKeys(share, ['edit', 'comment'])), private: true };
      this.save();
      return this.tell();
    }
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
    this.status = 'off';
    clearTimeout(this.again);
    clearTimeout(this.steady);
    clearTimeout(this.timer);
    this.timer = null;
    const ch = this.ch;
    this.ch = null;
    ch?.close();
  }
}
