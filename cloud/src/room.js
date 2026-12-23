import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import path from 'node:path';
import { existsSync, statSync } from './memfs.js';
import { isFrame, loadProject, scan } from '../../src/core/project.js';
import { listComments } from '../../src/core/comments.js';
import { TasteError } from '../../src/core/util.js';
import { routes } from '../../src/server/api.js';
import { workingList } from '../../src/server/api-nodes.js';
import { buildState } from '../../src/server/state.js';
import { announce } from '../../src/server/watch.js';
import { bodyOf } from './body.js';
import { fakeReq } from './node.js';
import { Meter, limitsOf } from './meter.js';
import { Peers } from './peers.js';
import { ROLES, denied, forScreens } from './roles.js';
import { accessOf, gate, index, screensKey } from './members.js';
import { applyPut, filesMessage, manifestMessage, ownerHttp, rename, uploadDone } from './owner.js';
import { bytes, has, serve } from './serve.js';
import { Store, sha1 } from './store.js';

const JSON_BODY = 8 << 20;
const FILE_BODY = 25 << 20;
const FULL = 1 << 30; // what a room may hold before its links stop adding to it
const json = (obj, status = 200, headers = {}) => Response.json(obj, { status, headers: { 'cache-control': 'no-store', ...headers } });
const text = (body, status = 200, headers = {}) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });

/** Compares two keys in the same time whatever they hold. */
const same = (a, b) => {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b || ''))];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * One shared project: its files, the people looking at it, and the owner's
 * Taste when it is open. The files live in SQLite and on the memory disk of
 * `memfs.js`, under /rooms/<id>/repo, so Taste's own server code answers the
 * canvas here exactly as it does on the owner's computer.
 */
export class Room extends DurableObject {
  constructor(state, env) {
    super(state, env);
    this.repo = `/rooms/${state.id.toString()}/repo`;
    this.root = `${this.repo}/taste`;
    this.changed = new Set(); // written by people here, to announce and hand to the owner's Taste
    this.uploaded = new Set(); // written by the owner's Taste, to announce once its upload is done
    this.writer = 'people';
    // Nothing is read here: a room wakes for every message on its sockets, and most need no file.
    this.store = new Store(state.storage, this.repo, {
      wrote: (abs) => (this.writer === 'owner' ? this.uploaded : this.changed).add(abs),
      version: String(env.VERSION?.id || '').slice(0, 8),
    });
    this.meter = new Meter({ load: () => this.meta('spent'), save: (spent) => this.setMeta('spent', spent), limits: limitsOf(env) });
    this.peers = new Peers(state, this);
    this.taste = null;
    this._tokensCss = null;
    // Sockets say they are still there without waking the room.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /* ---------- storage (store.js) ---------- */

  rel(abs) {
    return this.store.rel(abs);
  }
  meta(k) {
    return this.store.meta(k);
  }
  setMeta(k, v) {
    this.store.setMeta(k, v);
  }

  /* ---------- called by the Worker ---------- */

  async init({ keys, name, owner, ownerEmail, room, mode }) {
    this.store.create();
    this.setMeta('keys', keys);
    this.setMeta('about', { name, owner, ownerEmail: ownerEmail || null, room, created: new Date().toISOString() });
    if (mode === 'invited') this.setMeta('access', { mode, members: {} });
    await index(this);
    return { ok: true };
  }

  /** The Taste server context for this project, once its taste.json is here. */
  project() {
    if (this.taste) return this.taste;
    this.store.open();
    if (!existsSync(`${this.root}/taste.json`)) return null;
    const root = this.root;
    const t = {
      project: loadProject(root),
      opts: { quiet: true, noWatch: true, noShots: true, ephemeral: true },
      clients: new Set(),
      selection: null,
      port: 0,
      working: new Map(),
      emit: (evt) => this.peers.broadcast(evt),
      reload: () => (t.project = loadProject(root)),
      // Live screens show the snapshot the owner's Taste took last; they run on the owner's computer.
      frameUrl: (item) => (item.kind === 'live' ? null : `/frame/${encodeURI(item.id)}`),
      sources: { openProxies: async () => {}, proxyPort: () => null, recheck() {}, close() {} },
      versions: null,
      checkAgent() {},
    };
    t.shooter = {
      dir: () => path.join(t.project.root, '.cache', 'shots'),
      file: (id, kind = 'thumb') => path.join(t.shooter.dir(), kind === 'thumb' ? `${id}.webp` : `${id}.${kind}`),
      // A thumbnail older than its screen is left out: the canvas then shows the screen itself,
      // until a canvas on the owner's computer takes a new one.
      version: (id) => {
        const st = statSync(t.shooter.file(id), { throwIfNoEntry: false });
        const screen = statSync(path.join(t.project.root, 'pages', id), { throwIfNoEntry: false });
        return st && !(screen && screen.mtimeMs > st.mtimeMs) ? Math.round(st.mtimeMs) : null;
      },
      refresh() {},
      request() {},
      sync: async () => {
        throw new TasteError('Live screens sync on the computer of the project’s owner.');
      },
    };
    return (this.taste = t);
  }

  roleOf(key) {
    const keys = this.meta('keys');
    if (!keys || !key) return null;
    return ROLES.find((r) => keys[r] && same(keys[r], key)) || null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const rest = request.headers.get('x-taste-rest') || '/';
    const given = request.headers.get('x-taste-key');
    try {
      if (request.headers.get('x-taste-screens')) return await this.screen(request, rest, given, url);
      const key = this.roleOf(given);
      if (!key) return this.off();
      if (key === 'owner') return await this.answer(request, rest, url, key);
      if (this.meter.over) return this.resting();
      const { read, written } = this.store;
      const res = await this.answer(request, rest, url, key);
      this.meter.add({ requests: 1, read: this.store.read - read, written: this.store.written - written });
      if (this.meter.over) this.peers.rest();
      return res;
    } catch (e) {
      if (e instanceof URIError) return text('Bad address.', 400);
      throw e;
    }
  }

  /** A link that opens nothing: the Worker remembers it, and does not ask again for a while. */
  off() {
    return text('This link is off. Ask whoever shared it for a new one.', 404, { 'x-taste-off': '60' });
  }
  /** The links used what they may in a day (meter.js). */
  resting() {
    const wait = String(this.meter.wait);
    return text('This project’s links reached what they may use in a day. They open again at 00:00 UTC; its owner’s Taste keeps working.', 429, { 'x-taste-off': wait, 'retry-after': wait });
  }

  /** The screens' own address: a screen and its files, with the key that shows only those. */
  async screen(request, rest, given, url) {
    const key = this.meta('screens');
    if (!key || !same(key, given) || !forScreens(rest)) return this.off();
    if (this.meter.over) return this.resting();
    const { read } = this.store;
    const t = this.project();
    const res = t ? await serve(this, request, rest, url, t) : text('Not found', 404);
    this.meter.add({ requests: 1, read: this.store.read - read });
    return res;
  }

  async answer(request, rest, url, key) {
    this.learnName(request);
    const { role, user, need, email } = gate(this, request, key);
    const about = this.meta('about') || {};
    if (need) return json({ need, email, name: about.name, owner: about.owner }, need === 'signin' ? 401 : 403);
    if (rest === '/') return json({ page: 'canvas', role, name: about.name, owner: about.owner, invited: accessOf(this).mode === 'invited', user: user || null, ready: !!this.project() });
    if (rest === '/ws') return this.peers.accept(request, role, user);
    if (rest.startsWith('/sync/')) return role === 'owner' ? this.sync(request, rest, url) : text('Only the owner’s Taste syncs files.', 403);
    if (rest === '/api/state' && request.method === 'GET') return this.state(request);
    const t = this.project();
    if (!t) return this.waiting();
    if (rest.startsWith('/api/')) return this.api(request, role, rest, url, t, user);
    // Where screens have an address of their own, they never run on this one, next to the canvas and its session.
    if (rest.startsWith('/frame/') && this.env.SCREENS_HOST) return new Response(null, { status: 302, headers: { location: `${this.framesAt(request)}${rest.slice(1)}${url.search}`, 'cache-control': 'no-store' } });
    return serve(this, request, rest, url, t);
  }
  waiting() {
    return text('This project is on its way: it appears once its owner’s Taste has uploaded it.', 503);
  }

  /** The address screens load from, up to their own path. */
  framesAt(request) {
    const link = request.headers.get('x-taste-link') || '/';
    if (!this.env.SCREENS_HOST) return link;
    const secure = !/^(localhost|127\.0\.0\.1)(:|$)/.test(this.env.SCREENS_HOST);
    return `${secure ? 'https' : 'http'}://${this.env.SCREENS_HOST}/s/${this.meta('about')?.room || link.slice(3, 15)}${screensKey(this)}/`;
  }

  /**
   * GET /api/state: the canvas asks it when it opens, when it is back and at
   * every change, so it is made once for each change and kept. The words
   * `"src":"/frame/` are only ever a key and its value: inside a text of
   * the project its quotes are escaped.
   */
  state(request) {
    const kept = this.store.keep('state', () => {
      const t = this.project();
      if (!t) return null;
      const { working, ...rest } = buildState(t);
      return JSON.stringify(rest);
    });
    if (!kept) return this.waiting();
    const frames = this.framesAt(request);
    const working = JSON.stringify(this.taste ? workingList(this.taste) : []);
    const headers = { etag: `"${kept.etag}-${sha1(frames + working).slice(0, 8)}"`, 'cache-control': 'private, no-cache' };
    if (has(request, headers.etag)) return new Response(null, { status: 304, headers });
    const body = `${kept.text.replaceAll('"src":"/frame/', () => `"src":"${frames}frame/`).slice(0, -1)},"working":${working}}`;
    return new Response(body, { headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } });
  }

  /**
   * The project as the relay's front page shows it, like Taste's own
   * dashboard: its size, open comments, when it changed and a cover. The
   * cover is a path below the room's link: the first screen's thumbnail, or
   * else the first image, since a moodboard has no screens yet.
   */
  summary() {
    const kept = this.store.keep('summary', () => {
      const t = this.project();
      return t && JSON.stringify(this.sum(t));
    });
    return kept ? JSON.parse(kept.text) : { ready: false };
  }
  sum(t) {
    const pages = scan(t.project);
    const items = pages.flatMap((p) => p.items);
    const shot = (id) => statSync(t.shooter.file(id), { throwIfNoEntry: false });
    const frame = items.find((it) => isFrame(it.kind) && shot(it.id));
    const image = !frame && items.find((it) => it.kind === 'image');
    const edited = Math.max(0, ...items.map((it) => it.mtime || 0));
    return {
      ready: true,
      pages: pages.length,
      screens: items.filter((it) => isFrame(it.kind)).length,
      comments: listComments(t.project, { status: 'open' }).length,
      edited: edited ? new Date(edited).toISOString() : null,
      cover: frame ? `shot/${encodeURI(frame.id)}.webp?v=${Math.round(shot(frame.id).mtimeMs)}` : image ? `file/${encodeURI(image.id)}?v=${image.mtime}` : null,
    };
  }

  /** Rooms made before accounts do not know their own name: the link says it. */
  learnName(request) {
    const about = this.meta('about');
    const m = /^\/s\/([a-z0-9]{12})/.exec(request.headers.get('x-taste-link') || '');
    if (about && !about.room && m) this.setMeta('about', { ...about, room: m[1] });
  }

  /* ---------- the canvas API ---------- */

  async api(request, role, rest, url, t, user) {
    const key = `${request.method} ${rest}`;
    const route = routes[key];
    if (!route) return json({ error: 'No such endpoint.' }, 404);
    const why = denied(role, key);
    if (why) return json({ error: why }, 403);
    let body;
    try {
      body = await bodyOf(request, /^POST \/api\/(upload|comments\/files)$/.test(key) ? FILE_BODY : JSON_BODY);
    } catch (e) {
      return json({ error: e.message }, e.status || 400);
    }
    if (role !== 'owner' && body.length && this.store.bytes + body.length > FULL) return json({ error: 'This project is full: its owner has to make room first.' }, 507);
    // A signed-in person writes as their account; anyone else as the name they gave.
    const name = user?.name || decodeURIComponent(request.headers.get('x-taste-name') || '').trim().slice(0, 40) || 'Guest';
    try {
      body = this.stamp(key, body, name, role, t);
      const out = await route(t, fakeReq(request.method, Object.fromEntries(request.headers), body), new URL(rest + url.search, 'http://room'));
      this.settle();
      return json(out ?? {});
    } catch (e) {
      this.settle();
      return json({ error: e.message }, e.status || (e instanceof TasteError ? 400 : 500));
    }
  }

  /** Comments say who wrote them: the name a person gave, never "you" or "agent". */
  stamp(key, body, name, role, t) {
    if (!body.length || !key.endsWith(' /api/comments')) return body;
    const b = JSON.parse(body.toString('utf8'));
    if (key === 'POST /api/comments') b.author = name;
    if (key === 'PATCH /api/comments' && b.reply) b.by = name;
    // Words stay their writer's: only who wrote a comment or a reply rewrites it.
    if (key === 'PATCH /api/comments' && (b.edit || typeof b.body === 'string')) {
      for (const id of b.ids || []) {
        const c = listComments(t.project).find((x) => x.id === id);
        const by = b.edit ? c?.thread.find((r) => r.at === b.edit.at)?.by : c?.author;
        if (by !== name) throw Object.assign(new TasteError('You can edit only what you wrote.'), { status: 403 });
      }
    }
    if (key === 'DELETE /api/comments' && role === 'comment') {
      const mine = new Set(listComments(t.project).filter((c) => c.author === name).map((c) => c.id));
      if ((b.ids || []).some((id) => !mine.has(id))) throw Object.assign(new TasteError('This link can delete only your own comments.'), { status: 403 });
    }
    return Buffer.from(JSON.stringify(b));
  }

  /** After a change made here: tell everyone looking, and the owner's Taste which files to fetch. */
  settle() {
    if (!this.changed.size) return;
    const names = [...this.changed];
    this.changed.clear();
    if (this.taste) announce(this.taste, names);
    const files = names.map((n) => this.rel(n)).filter((r) => r && r.startsWith('taste/') && !r.startsWith('taste/.cache/'));
    if (files.length) this.peers.toOwner(filesMessage(this, files));
  }

  /* ---------- files the canvas loads (serve.js) ---------- */

  bytes(abs) {
    return bytes(this, abs);
  }

  /* ---------- the owner's Taste (owner.js) ---------- */

  sync(request, rest, url) {
    this.store.open();
    return ownerHttp(this, request, rest, url);
  }
  uploadDone() {
    return uploadDone(this);
  }
  rename(name) {
    return rename(this, name);
  }
  /** A batch of files from the owner's Taste, or its question, on its socket. */
  fromOwner(m) {
    this.store.open();
    return m.t === 'manifest' ? manifestMessage(this, m) : applyPut(this, m);
  }

  /* ---------- sockets, handed to Peers ---------- */

  webSocketMessage(ws, data) {
    return this.peers.message(ws, data);
  }
  webSocketClose(ws) {
    this.peers.closed(ws);
  }
  webSocketError(ws) {
    this.peers.closed(ws);
  }
}
