import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import path from 'node:path';
import { existsSync, mountDisk, readFileSync, rmSync, statSync, writeFileSync } from './memfs.js';
import { loadProject } from '../../src/core/project.js';
import { listComments } from '../../src/core/comments.js';
import { toCss } from '../../src/core/tokens/export.js';
import { allTokens } from '../../src/core/tokens/store.js';
import { TasteError, isInside } from '../../src/core/util.js';
import { routes } from '../../src/server/api.js';
import { serveFrame } from '../../src/server/frames.js';
import { mimeOf } from '../../src/server/respond.js';
import { announce } from '../../src/server/watch.js';
import { fakeReq, fakeRes } from './node.js';
import { Peers } from './peers.js';
import { ROLES, denied } from './roles.js';
import { accessOf, accessView, gate, index, setAccess } from './members.js';

const CHUNK = 1 << 20;
const ASSET = /\.(css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico)$/i;
const json = (obj, status = 200) => Response.json(obj, { status, headers: { 'cache-control': 'no-store' } });
const text = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
/**
 * A screen's own requests (its stylesheets, the fonts they load, its modules)
 * name the page that asked, not the link: so frames, and the paths inside
 * them, carry the link.
 */
const linked = (html, link) => html.replace(/(["'(])\/(repo\/|tokens\.css|frame-agent\.js|frame-js\/|vendor\/)/g, `$1${link}$2`);
const safeRel = (rel) => !!rel && !rel.startsWith('/') && !rel.split('/').some((s) => s === '..' || s === '') && rel.length < 400;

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
    (this.writer === 'owner' ? this.uploaded : this.changed).add(abs);
  }
  unstore(abs) {
    const rel = this.rel(abs);
    if (!rel) return;
    this.sql.exec('DELETE FROM chunks WHERE path = ?', rel);
    this.sql.exec('DELETE FROM files WHERE path = ?', rel);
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
      version: (id) => {
        const st = statSync(t.shooter.file(id), { throwIfNoEntry: false });
        return st ? Math.round(st.mtimeMs) : null;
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
    if (files.length) this.peers.toOwner({ t: 'files', files });
  }

  /* ---------- files the canvas loads ---------- */

  bytes(abs, headers = {}) {
    if (!existsSync(abs) || !statSync(abs).isFile()) return text('Not found', 404);
    return new Response(readFileSync(abs), { headers: { 'content-type': mimeOf(abs), 'cache-control': 'no-cache', ...headers } });
  }

  async serve(request, rest, url, t) {
    const { project } = t;
    if (rest === '/tokens.css') return new Response(toCss(allTokens(project)), { headers: { 'content-type': 'text/css; charset=utf-8' } });
    // JSX screens and React are built on the owner's computer; its Taste uploads what they serve.
    const link = request.headers.get('x-taste-link') || '/';
    const snapshot = (p) => this.bytes(path.join(project.root, '.cache', 'cloud', p), { 'content-type': p.endsWith('.css') ? 'text/css; charset=utf-8' : p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8' });
    const page = (res) => (res.ok ? res.text().then((html) => new Response(linked(html, link), res)) : res);
    if (rest.startsWith('/frame/')) {
      const id = decodeURI(rest.slice(7));
      if (/\.(jsx|tsx)$/.test(id)) return url.searchParams.get('v') ? text('Earlier versions of JSX screens open on the owner’s computer.', 404) : page(snapshot(`frame/${id}`));
      const res = fakeRes();
      await serveFrame(t, fakeReq('GET', {}, Buffer.alloc(0)), res, id, url.searchParams.get('v'));
      return page(res.toResponse());
    }
    if (rest.startsWith('/frame-js/') || rest.startsWith('/vendor/')) return snapshot(decodeURI(rest.slice(1)));
    const inside = (base, rel) => {
      const abs = path.join(base, rel);
      return isInside(base, abs) ? abs : null;
    };
    if (rest.startsWith('/file/')) return this.bytes(inside(path.join(project.root, 'pages'), rest.slice(6)) || '/none');
    if (rest.startsWith('/shot/')) return this.bytes(inside(t.shooter.dir(), rest.slice(6)) || '/none');
    if (rest.startsWith('/repo/')) {
      const ok = ASSET.test(rest) && !rest.split('/').some((s) => s.startsWith('.'));
      return this.bytes((ok && inside(project.repo, rest.slice(6))) || '/none');
    }
    for (const dir of project.config.public || []) {
      const abs = inside(path.resolve(project.root, dir), rest);
      if (abs && existsSync(abs)) return this.bytes(abs);
    }
    return text('Not found', 404);
  }

  /* ---------- the owner's Taste ---------- */

  async sync(request, rest, url) {
    const rel = url.searchParams.get('path') || '';
    if (rest === '/sync/manifest') return json({ files: Object.fromEntries(this.sql.exec('SELECT path, sha FROM files').toArray().map((r) => [r.path, r.sha])), about: this.meta('about') });
    if (rest === '/sync/file' && !safeRel(rel)) return text('Bad path.', 400);
    const abs = `${this.repo}/${rel}`;
    if (rest === '/sync/file' && request.method === 'GET') return this.bytes(abs);
    this.writer = 'owner';
    try {
      if (rest === '/sync/file' && request.method === 'PUT') writeFileSync(abs, Buffer.from(await request.arrayBuffer()));
      else if (rest === '/sync/file' && request.method === 'DELETE') rmSync(abs, { force: true });
      else if (rest === '/sync/done') return json(this.uploadDone());
      else if (rest === '/sync/keys') return json(await this.rotate(await request.json()));
      else if (rest === '/sync/access' && request.method === 'GET') return json(await accessView(this));
      else if (rest === '/sync/access' && request.method === 'PUT') return json(await setAccess(this, await request.json()));
      else if (rest === '/sync/room' && request.method === 'DELETE') return json(await this.destroy());
      else return text('Not found', 404);
    } catch (e) {
      return text(e.message, e.status || 500);
    } finally {
      this.writer = 'people';
    }
    return json({ ok: true });
  }

  uploadDone() {
    const names = [...this.uploaded];
    this.uploaded.clear();
    const t = this.project();
    if (t && names.length) {
      if (names.some((n) => n.endsWith('/taste/taste.json'))) t.reload();
      announce(t, names);
    }
    return { ok: true, announced: names.length };
  }

  /** New links for some roles: the old ones stop working, and people on them are let go. */
  async rotate({ roles = [] }) {
    const keys = this.meta('keys');
    for (const r of roles) if (r !== 'owner' && ROLES.includes(r)) keys[r] = crypto.randomBytes(18).toString('base64url').replace(/[-_]/g, 'x').slice(0, 24);
    this.setMeta('keys', keys);
    this.peers.letGo(roles);
    await index(this);
    return { keys };
  }

  async destroy() {
    this.peers.letGo(ROLES);
    const about = this.meta('about');
    if (about?.room) await this.env.ACCOUNTS?.get(this.env.ACCOUNTS.idFromName('accounts')).index(about.room, { rows: [] });
    this.sql.exec('DELETE FROM chunks; DELETE FROM files; DELETE FROM meta;');
    mountDisk(this.repo, [], { load: () => null, write: () => {}, remove: () => {} });
    this.taste = null;
    return { ok: true };
  }

  /* ---------- sockets, handed to Peers ---------- */

  webSocketMessage(ws, data) {
    this.peers.message(ws, data);
  }
  webSocketClose(ws) {
    this.peers.closed(ws);
  }
  webSocketError(ws) {
    this.peers.closed(ws);
  }
}
