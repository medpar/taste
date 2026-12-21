import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import path from 'node:path';
import { existsSync, mountDisk, readFileSync, statSync } from './memfs.js';
import { isFrame, loadProject, scan } from '../../src/core/project.js';
import { listComments } from '../../src/core/comments.js';
import { toCss } from '../../src/core/tokens/export.js';
import { allTokens, listSets, tokensVersion } from '../../src/core/tokens/store.js';
import { TasteError, isInside } from '../../src/core/util.js';
import { routes } from '../../src/server/api.js';
import { attachmentHeaders, attachmentPath } from '../../src/core/attachments.js';
import { serveFrame } from '../../src/server/frames.js';
import { mimeOf } from '../../src/server/respond.js';
import { announce } from '../../src/server/watch.js';
import { fakeReq, fakeRes } from './node.js';
import { Peers } from './peers.js';
import { ROLES, denied } from './roles.js';
import { accessOf, gate, index } from './members.js';
import { applyPut, filesMessage, manifestMessage, ownerHttp, rename, uploadDone } from './owner.js';

const CHUNK = 1 << 20;
const ASSET = /\.(css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico)$/i;
const IMMUTABLE = { 'cache-control': 'private, max-age=31536000, immutable' };
const json = (obj, status = 200) => Response.json(obj, { status, headers: { 'cache-control': 'no-store' } });
const text = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
/**
 * A screen's own requests (its stylesheets, the fonts they load, its modules)
 * name the page that asked, not the link: so frames, and the paths inside
 * them, carry the link.
 */
const linked = (html, link) => html.replace(/(["'(])\/(repo\/|tokens\.css|frame-agent\.js|frame-js\/|vendor\/)/g, `$1${link}$2`);

/**
 * One shared project: its files, the people looking at it, and the owner's
 * Taste when it is open. The files live in SQLite and on the memory disk of
 * `memfs.js`, under /rooms/<id>/repo, so Taste's own server code answers the
 * canvas here exactly as it does on the owner's computer.
 */
export class Room extends DurableObject {
  constructor(state, env) {
    super(state, env);
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, size INTEGER, mtime REAL, sha TEXT);
      CREATE TABLE IF NOT EXISTS chunks (path TEXT, i INTEGER, data BLOB, PRIMARY KEY (path, i));`);
    this.repo = `/rooms/${state.id.toString()}/repo`;
    this.root = `${this.repo}/taste`;
    this.changed = new Set(); // written by people here, to announce and hand to the owner's Taste
    this.uploaded = new Set(); // written by the owner's Taste, to announce once its upload is done
    this.writer = 'people';
    const list = this.sql.exec('SELECT path, size, mtime FROM files').toArray();
    mountDisk(
      this.repo,
      list.map((r) => [`${this.repo}/${r.path}`, r.size, r.mtime]),
      { load: (abs) => this.load(abs), write: (abs, buf) => this.store(abs, buf), remove: (abs) => this.unstore(abs) },
    );
    this.peers = new Peers(state, this);
    this.taste = null;
    this._summary = null;
    this._tokensCss = null;
    // Sockets say they are still there without waking the room.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /* ---------- storage ---------- */

  rel(abs) {
    return abs.startsWith(this.repo + '/') ? abs.slice(this.repo.length + 1) : null;
  }
  load(abs) {
    const rows = this.sql.exec('SELECT data FROM chunks WHERE path = ? ORDER BY i', this.rel(abs)).toArray();
    return Buffer.concat(rows.map((r) => Buffer.from(r.data)));
  }
  store(abs, buf) {
    const rel = this.rel(abs);
    if (!rel) return;
    this.sql.exec('DELETE FROM chunks WHERE path = ?', rel);
    for (let i = 0, at = 0; at < buf.length || i === 0; i++, at += CHUNK) {
      const part = buf.subarray(at, at + CHUNK);
      this.sql.exec('INSERT INTO chunks (path, i, data) VALUES (?, ?, ?)', rel, i, part.buffer.slice(part.byteOffset, part.byteOffset + part.length));
    }
    this.sql.exec('INSERT OR REPLACE INTO files (path, size, mtime, sha) VALUES (?, ?, ?, ?)', rel, buf.length, Date.now(), sha1(buf));
    this._summary = null;
    (this.writer === 'owner' ? this.uploaded : this.changed).add(abs);
  }
  unstore(abs) {
    const rel = this.rel(abs);
    if (!rel) return;
    this.sql.exec('DELETE FROM chunks WHERE path = ?', rel);
    this.sql.exec('DELETE FROM files WHERE path = ?', rel);
    this._summary = null;
    (this.writer === 'owner' ? this.uploaded : this.changed).add(abs);
  }

  meta(k) {
    const row = this.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0];
    return row ? JSON.parse(row.v) : null;
  }
  setMeta(k, v) {
    this.sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, JSON.stringify(v));
  }

  /* ---------- called by the Worker ---------- */

  async init({ keys, name, owner, ownerEmail, room, mode }) {
    this.setMeta('keys', keys);
    this.setMeta('about', { name, owner, ownerEmail: ownerEmail || null, room, created: new Date().toISOString() });
    if (mode === 'invited') this.setMeta('access', { mode, members: {} });
    await index(this);
    return { ok: true };
  }

  /** The Taste server context for this project, once its taste.json is here. */
  project() {
    if (this.taste) return this.taste;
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
    return ROLES.find((r) => keys[r] && keys[r].length === key.length && crypto.timingSafeEqual(Buffer.from(keys[r]), Buffer.from(key))) || null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const rest = request.headers.get('x-taste-rest') || '/';
    const key = this.roleOf(request.headers.get('x-taste-key'));
    if (!key) return text('This link is off. Ask whoever shared it for a new one.', 404);
    this.learnName(request);
    const { role, user, need, email } = gate(this, request, key);
    const about = this.meta('about') || {};
    if (need) return json({ need, email, name: about.name, owner: about.owner }, need === 'signin' ? 401 : 403);
    if (rest === '/') return json({ page: 'canvas', role, name: about.name, owner: about.owner, invited: accessOf(this).mode === 'invited', user: user || null, ready: !!this.project() });
    if (rest === '/ws') return this.peers.accept(request, role, user);
    if (rest.startsWith('/sync/')) return role === 'owner' ? this.sync(request, rest, url) : text('Only the owner’s Taste syncs files.', 403);
    const t = this.project();
    if (!t) return text('This project is on its way: it appears once its owner’s Taste has uploaded it.', 503);
    if (rest.startsWith('/api/')) return this.api(request, role, rest, url, t, user);
    return this.serve(request, rest, url, t);
  }

  /**
   * The project as the relay's front page shows it, like Taste's own
   * dashboard: its size, open comments, when it changed and a cover. The
   * cover is a path below the room's link: the first screen's thumbnail, or
   * else the first image, since a moodboard has no screens yet.
   */
  summary() {
    if (this._summary) return this._summary;
    const t = this.project();
    if (!t) return { ready: false };
    const pages = scan(t.project);
    const items = pages.flatMap((p) => p.items);
    const shot = (id) => statSync(t.shooter.file(id), { throwIfNoEntry: false });
    const frame = items.find((it) => isFrame(it.kind) && shot(it.id));
    const image = !frame && items.find((it) => it.kind === 'image');
    const edited = Math.max(0, ...items.map((it) => it.mtime || 0));
    return (this._summary = {
      ready: true,
      pages: pages.length,
      screens: items.filter((it) => isFrame(it.kind)).length,
      comments: listComments(t.project, { status: 'open' }).length,
      edited: edited ? new Date(edited).toISOString() : null,
      cover: frame ? `shot/${encodeURI(frame.id)}.webp?v=${Math.round(shot(frame.id).mtimeMs)}` : image ? `file/${encodeURI(image.id)}?v=${image.mtime}` : null,
    });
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
    let body = Buffer.from(await request.arrayBuffer());
    // A signed-in person writes as their account; anyone else as the name they gave.
    const name = user?.name || decodeURIComponent(request.headers.get('x-taste-name') || '').trim().slice(0, 40) || 'Guest';
    try {
      body = this.stamp(key, body, name, role, t);
      const out = await route(t, fakeReq(request.method, Object.fromEntries(request.headers), body), new URL(rest + url.search, 'http://room'));
      this.settle();
      const link = request.headers.get('x-taste-link');
      if (key === 'GET /api/state' && link) for (const p of out.pages) for (const it of p.items) if (it.src?.startsWith('/frame/')) it.src = link + it.src.slice(1);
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

  /* ---------- files the canvas loads ---------- */

  bytes(abs, headers = {}, request = null) {
    const st = statSync(abs, { throwIfNoEntry: false });
    if (!st?.isFile()) return text('Not found', 404);
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}-${st.ino.toString(36)}"`;
    const h = { 'cache-control': 'no-cache', ...headers, etag };
    if (request?.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: h });
    return new Response(readFileSync(abs), { headers: { 'content-type': mimeOf(abs), ...h } });
  }

  async serve(request, rest, url, t) {
    const { project } = t;
    const versioned = url.searchParams.get('v') ? IMMUTABLE : {};
    if (rest === '/tokens.css') {
      const key = `${tokensVersion(project)}:${listSets(project).join(',')}`;
      if (!this._tokensCss || this._tokensCss.key !== key) {
        const css = toCss(allTokens(project));
        this._tokensCss = { key, css, etag: `"${sha1(css).slice(0, 12)}"` };
      }
      const h = { 'cache-control': 'no-cache', ...versioned, etag: this._tokensCss.etag };
      if (request.headers.get('if-none-match') === this._tokensCss.etag) return new Response(null, { status: 304, headers: h });
      return new Response(this._tokensCss.css, { headers: { 'content-type': 'text/css; charset=utf-8', ...h } });
    }
    // JSX screens and React are built on the owner's computer; its Taste uploads what they serve.
    const link = request.headers.get('x-taste-link') || '/';
    const snapshot = (p, extra = {}) =>
      this.bytes(
        path.join(project.root, '.cache', 'cloud', p),
        { 'content-type': p.endsWith('.css') ? 'text/css; charset=utf-8' : p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', ...extra },
        request,
      );
    const page = (res) => (res.ok ? res.text().then((html) => new Response(linked(html, link), res)) : res);
    if (rest.startsWith('/frame/')) {
      const id = decodeURI(rest.slice(7));
      if (/\.(jsx|tsx)$/.test(id)) return url.searchParams.get('v') ? text('Earlier versions of JSX screens open on the owner’s computer.', 404) : page(snapshot(`frame/${id}`));
      const res = fakeRes();
      await serveFrame(t, fakeReq('GET', {}, Buffer.alloc(0)), res, id, url.searchParams.get('v'));
      return page(res.toResponse());
    }
    if (rest.startsWith('/frame-js/')) return snapshot(decodeURI(rest.slice(1)), versioned);
    if (rest.startsWith('/vendor/')) return snapshot(decodeURI(rest.slice(1)), { 'cache-control': 'private, max-age=86400' });
    const inside = (base, rel) => {
      const abs = path.join(base, rel);
      return isInside(base, abs) ? abs : null;
    };
    if (rest.startsWith('/file/')) return this.bytes(inside(path.join(project.root, 'pages'), rest.slice(6)) || '/none', versioned, request);
    if (rest.startsWith('/attachment/')) {
      const name = decodeURIComponent(rest.slice(12));
      return this.bytes(attachmentPath(project, name) || '/none', attachmentHeaders(name), request);
    }
    if (rest.startsWith('/shot/')) return this.bytes(inside(t.shooter.dir(), rest.slice(6)) || '/none', versioned, request);
    if (rest.startsWith('/repo/')) {
      const ok = ASSET.test(rest) && !rest.split('/').some((s) => s.startsWith('.'));
      return this.bytes((ok && inside(project.repo, rest.slice(6))) || '/none', versioned, request);
    }
    for (const dir of project.config.public || []) {
      const abs = inside(path.resolve(project.root, dir), rest);
      if (abs && existsSync(abs)) return this.bytes(abs, versioned, request);
    }
    return text('Not found', 404);
  }

  /* ---------- the owner's Taste (owner.js) ---------- */

  sync(request, rest, url) {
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
