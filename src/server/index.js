import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveTarget, loadProject } from '../core/project.js';
import { toCss } from '../core/tokens/export.js';
import { allTokens, listSets, tokensVersion } from '../core/tokens/store.js';
import { TasteError, exists, isInside, sha1 } from '../core/util.js';
import { agentState } from '../core/handoff.js';
import { versionTracker } from '../core/versions.js';
import { handleApi, handleEvents } from './api.js';
import { ensureSync } from './background.js';
import { register, unregister } from './daemon.js';
import { remember } from '../core/home.js';
import { attachmentHeaders, attachmentPath } from '../core/attachments.js';
import { sweepFiles } from '../core/comments.js';
import { handleHome, isHomePath } from './home.js';
import { serveBundle, serveFrame, serveVendor } from './frames.js';
import { notFound, send, sendBody, sendFile, sendFiles } from './respond.js';
import { Shooter } from './shots.js';
import { Host } from './share.js';
import { Sources } from './sources.js';
import { watch } from './watch.js';
import { FRAME_SCRIPTS } from '../../ui/js/frame/scripts.js';

const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../ui');
const FRAME_AGENT_FILES = FRAME_SCRIPTS.map((f) => path.join(UI, 'js/frame', f));
const HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const ASSET = /\.(css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico)$/i;

function listen(server, port, strict) {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = (p) => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && !strict && p !== 0 && tries++ < 20) attempt(p + 1);
        else reject(e.code === 'EADDRINUSE' ? new TasteError(`Port ${p} is in use.`) : e);
      });
      server.listen(p, '127.0.0.1', () => resolve(server.address().port));
    };
    attempt(port);
  });
}

const IMMUTABLE = { 'cache-control': 'private, max-age=31536000, immutable' };
const tokensCssCache = new Map();

function originAllowed(origin, port) {
  try {
    const u = new URL(origin);
    return HOSTS.has(u.hostname) && u.port === String(port);
  } catch {
    return false;
  }
}

function serveTokensCss(ctx, req, res, headers = {}) {
  const key = `${tokensVersion(ctx.project)}:${listSets(ctx.project).join(',')}`;
  let entry = tokensCssCache.get(ctx.project.root);
  if (!entry || entry.key !== key) {
    const css = toCss(allTokens(ctx.project));
    entry = { key, buf: Buffer.from(css), etag: `"${sha1(css).slice(0, 12)}"` };
    if (tokensCssCache.size >= 32) tokensCssCache.delete(tokensCssCache.keys().next().value);
    tokensCssCache.set(ctx.project.root, entry);
  }
  return sendBody(req, res, 200, entry.buf, 'text/css; charset=utf-8', { ...headers, etag: entry.etag });
}

async function handle(ctx, req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  let p;
  try {
    p = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  // Only this machine may talk to the server, and only pages it served may change anything.
  if (!HOSTS.has((req.headers.host || '').replace(/:\d+$/, ''))) return send(res, 403, 'Forbidden');
  const origin = req.headers.origin;
  if (req.method !== 'GET' && origin && !originAllowed(origin, ctx.port)) return send(res, 403, 'Forbidden');

  if (p === '/api/events') return handleEvents(ctx, req, res);
  // The dashboard rides along, so a canvas in a browser can go back to your designs.
  if (isHomePath(p)) return handleHome(req, res, url);
  if (p.startsWith('/api/')) return handleApi(ctx, req, res, url);
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');

  const versioned = url.searchParams.get('v') ? IMMUTABLE : {};
  if (p === '/') return sendFile(req, res, path.join(UI, 'index.html'));
  if (p.startsWith('/ui/')) {
    const abs = path.join(UI, p.slice(4));
    return isInside(UI, abs) ? sendFile(req, res, abs) : notFound(res);
  }
  if (p === '/frame-agent.js') return sendFiles(req, res, FRAME_AGENT_FILES, { 'access-control-allow-origin': '*' });
  if (p === '/play') return sendFile(req, res, path.join(UI, 'play.html'));
  if (p === '/tokens.css') return serveTokensCss(ctx, req, res, versioned);
  if (p.startsWith('/frame/')) return serveFrame(ctx, req, res, p.slice(7), url.searchParams.get('v'));
  if (p.startsWith('/frame-js/')) return serveBundle(ctx, req, res, p.slice(10), url.searchParams.get('of'), versioned);
  if (p.startsWith('/vendor/')) return serveVendor(ctx, req, res, p.slice(8));
  if (p.startsWith('/file/')) {
    const abs = path.join(ctx.project.root, 'pages', p.slice(6));
    return isInside(path.join(ctx.project.root, 'pages'), abs) ? sendFile(req, res, abs, versioned) : notFound(res);
  }
  if (p.startsWith('/attachment/')) {
    const abs = attachmentPath(ctx.project, p.slice(12));
    return abs ? sendFile(req, res, abs, attachmentHeaders(abs)) : notFound(res);
  }
  if (p.startsWith('/shot/')) {
    const abs = path.join(ctx.shooter.dir(), p.slice(6));
    return isInside(ctx.shooter.dir(), abs) ? sendFile(req, res, abs, versioned) : notFound(res);
  }
  if (p.startsWith('/repo/')) {
    // Stylesheets and the assets they point at, from anywhere in the project. Never dotfiles, never code.
    const abs = path.join(ctx.project.repo, p.slice(6));
    const ok = isInside(ctx.project.repo, abs) && ASSET.test(abs) && !p.split('/').some((s) => s.startsWith('.'));
    return ok ? sendFile(req, res, abs, versioned) : notFound(res);
  }
  // Site-absolute URLs in a draft (/images/logo.svg) resolve against the project's public folders.
  if (!p.split('/').some((s) => s.startsWith('.'))) {
    for (const dir of ctx.project.config.public || []) {
      const base = path.resolve(ctx.project.root, dir);
      const abs = path.join(base, p);
      if (isInside(base, abs) && exists(abs)) return sendFile(req, res, abs, versioned);
    }
  }
  return notFound(res);
}

/**
 * Starts the canvas server for one project.
 * @param {{project: import('../core/project.js').Project, port?: number, strictPort?: boolean, quiet?: boolean, noShots?: boolean, noWatch?: boolean}} opts
 */
export async function startServer(opts) {
  const ctx = { project: opts.project, opts, clients: new Set(), selection: null, port: 0, sseBeat: null };
  // Files pasted into comment boxes that were never sent go after a day.
  setTimeout(() => sweepFiles(ctx.project), 5000).unref?.();
  ctx.emit = (evt) => {
    if (!ctx.clients.size) return;
    const line = `data: ${JSON.stringify(evt)}\n\n`;
    for (const c of ctx.clients) {
      if (c.writableEnded || c.destroyed) ctx.clients.delete(c);
      else c.write(line);
    }
  };
  ctx.reload = () => {
    try {
      ctx.project = loadProject(ctx.project.root);
    } catch (e) {
      if (!opts.quiet) console.error(e.message);
    }
  };
  ctx.frameUrl = (item) => {
    if (item.kind !== 'live') return `/frame/${encodeURI(item.id)}`;
    const t = liveTarget(ctx.project, item);
    const port = ctx.sources.proxyPort(t.origin);
    return port ? `http://127.0.0.1:${port}${t.path}` : null;
  };

  const server = http.createServer((req, res) => {
    handle(ctx, req, res).catch((e) => {
      if (!opts.quiet) console.error(e);
      if (!res.headersSent) send(res, 500, e.message);
      else res.end();
    });
  });
  ctx.port = await listen(server, opts.port ?? 4600, opts.strictPort);
  ctx.sources = new Sources(ctx);
  ctx.shooter = new Shooter(ctx);
  ctx.versions = opts.noWatch ? null : versionTracker(ctx.project, { eager: false });
  // A shared project keeps its cloud copy in step while this canvas runs (server/share.js).
  ctx.host = new Host(ctx);
  const emit = ctx.emit;
  ctx.emit = (evt) => {
    emit(evt);
    ctx.host.event(evt);
  };
  ctx.onWrite = (abs) => ctx.host.changed([abs]);
  const watcher = opts.noWatch ? null : watch(ctx);
  ctx.watchInputs = watcher?.watchInputs;
  if (!opts.ephemeral) {
    register(ctx.project.root, ctx.port);
    // The dashboard lists every project opened here.
    try {
      remember(ctx.project.repo);
    } catch {}
  }
  ctx.shooter.refresh();
  if (!opts.ephemeral && !opts.noWatch) {
    ctx.host.start();
    // Every other project's cloud copy is the background sync's.
    ensureSync();
  }

  // Whether an agent waits for comments, and what was sent to it: the canvas shows both.
  let agentWas = '';
  ctx.checkAgent = () => {
    const now = JSON.stringify(agentState(ctx.project));
    if (now !== agentWas) ctx.emit({ type: 'agent', agent: JSON.parse((agentWas = now)) });
  };
  const agentTimer = opts.noWatch ? null : setInterval(ctx.checkAgent, 2000);
  agentTimer?.unref?.();

  ctx.url = `http://127.0.0.1:${ctx.port}`;
  ctx.close = async () => {
    ctx.host.stop();
    watcher?.close();
    clearInterval(agentTimer);
    clearInterval(ctx.sseBeat);
    ctx.sseBeat = null;
    ctx.sources.close();
    await ctx.shooter.close();
    if (!opts.ephemeral) unregister(ctx.project.root);
    for (const c of ctx.clients) c.end();
    ctx.clients.clear();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return ctx;
}
