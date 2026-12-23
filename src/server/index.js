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
import { Follow } from './follow.js';
import { Live } from './live.js';
import { remember } from '../core/home.js';
import { attachmentHeaders, attachmentPath } from '../core/attachments.js';
import { sweepFiles } from '../core/comments.js';
import { handleHome, isHomePath } from './home.js';
import { serveBundle, serveFrame, serveVendor } from './frames.js';
import { CANVAS_HOST, RAW, framed, turnedAway, urlOf } from './origins.js';
import { notFound, send, sendBody, sendFile, sendFiles } from './respond.js';
import { Runner } from './runner.js';
import { Shooter } from './shots.js';
import { Host } from './share.js';
import { Sources } from './sources.js';
import { watch } from './watch.js';
import { FRAME_SCRIPTS } from '../../ui/js/frame/scripts.js';

const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../ui');
const FRAME_AGENT_FILES = FRAME_SCRIPTS.map((f) => path.join(UI, 'js/frame', f));
const ASSET = /\.(css|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|ico)$/i;

const bind = (server, port, host) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });

/** Listens on `port`, or on the next free one. */
async function listen(server, port, strict) {
  for (let p = port, tries = 0; ; p = p && p + 1, tries++) {
    try {
      return await bind(server, p, CANVAS_HOST);
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
      if (strict || tries >= 20) throw new TasteError(`Port ${p} is in use.`);
    }
  }
}

/** The drafts' port (origins.js): the same one each time if it is free, so what a browser cached for them stays good. */
const listenDrafts = (server, port) => bind(server, port + 20000 < 65536 ? port + 20000 : 0, CANVAS_HOST).catch(() => bind(server, 0, CANVAS_HOST));

const IMMUTABLE = { 'cache-control': 'private, max-age=31536000, immutable' };
const tokensCssCache = new Map();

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

async function handle(ctx, req, res, drafts) {
  const url = new URL(req.url, 'http://127.0.0.1');
  let p;
  try {
    p = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  // Only this machine may talk to the server, and only the canvas may change anything (origins.js).
  if (turnedAway(ctx, req, res, p, drafts)) return;

  if (p === '/api/events') return handleEvents(ctx, req, res);
  // The dashboard rides along, so a canvas in a browser can go back to your designs.
  if (isHomePath(p)) return handleHome(req, res, url);
  if (p.startsWith('/api/')) return handleApi(ctx, req, res, url);
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');

  const versioned = { ...(url.searchParams.get('v') ? IMMUTABLE : {}), ...(drafts ? {} : RAW) };
  if (p === '/') return sendFile(req, res, path.join(UI, 'index.html'), framed(ctx, req));
  if (p.startsWith('/ui/')) {
    const abs = path.join(UI, p.slice(4));
    return isInside(UI, abs) ? sendFile(req, res, abs) : notFound(res);
  }
  if (p === '/frame-agent.js') return sendFiles(req, res, FRAME_AGENT_FILES, { 'access-control-allow-origin': '*' });
  if (p === '/play') return sendFile(req, res, path.join(UI, 'play.html'), framed(ctx, req));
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
  const ctx = { project: opts.project, opts, clients: new Set(), selection: null, port: 0, draftsPort: 0, sseBeat: null };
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
    if (item.kind !== 'live') return `${urlOf(ctx.draftsPort)}/frame/${encodeURI(item.id)}`;
    const t = liveTarget(ctx.project, item);
    const port = ctx.sources.proxyPort(t.origin);
    return port ? `http://127.0.0.1:${port}${t.path}` : null;
  };

  const answer = (drafts) => (req, res) =>
    handle(ctx, req, res, drafts).catch((e) => {
      if (!opts.quiet) console.error(e);
      if (!res.headersSent) send(res, 500, e.message);
      else res.end();
    });
  ctx.sources = new Sources(ctx);
  const servers = [http.createServer(answer(false)), http.createServer(answer(true))];
  ctx.port = await listen(servers[0], opts.port ?? 4600, opts.strictPort);
  ctx.draftsPort = await listenDrafts(servers[1], ctx.port);
  ctx.url = urlOf(ctx.port);
  ctx.shooter = new Shooter(ctx);
  // The live screens, and what keeps those of a deployed site current while a canvas is open.
  ctx.live = new Live(ctx);
  ctx.follow = new Follow(ctx);
  ctx.versions = opts.noWatch ? null : versionTracker(ctx.project, { eager: false });
  // Agents the canvas starts; the short-lived servers of the CLI and the MCP have none.
  ctx.runner = opts.ephemeral && !opts.runner ? null : new Runner(ctx);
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
    register(ctx.project.root, ctx.port, ctx.draftsPort);
    // The dashboard lists every project opened here.
    try {
      remember(ctx.project.repo);
    } catch {}
  }
  if (!opts.ephemeral && !opts.noShots) ctx.follow.start();
  ctx.shooter.refresh();
  if (!opts.ephemeral && !opts.noWatch) {
    ctx.host.start();
    // Every other project's cloud copy is the background sync's.
    ensureSync();
  }

  // Whether an agent waits for comments, and what was sent to it: the canvas shows both.
  let agentWas = '';
  ctx.checkAgent = () => {
    // Nobody looks at it: the canvas that opens next gets it with the state.
    if (!ctx.clients.size) return;
    const now = JSON.stringify(agentState(ctx.project));
    if (now !== agentWas) ctx.emit({ type: 'agent', agent: JSON.parse((agentWas = now)) });
  };
  const agentTimer = opts.noWatch ? null : setInterval(ctx.checkAgent, 2000);
  agentTimer?.unref?.();

  ctx.close = async () => {
    ctx.runner?.close();
    ctx.host.stop();
    ctx.follow.stop();
    watcher?.close();
    clearInterval(agentTimer);
    clearInterval(ctx.sseBeat);
    ctx.sseBeat = null;
    ctx.sources.close();
    await ctx.shooter.close();
    if (!opts.ephemeral) unregister(ctx.project.root);
    for (const c of ctx.clients) c.end();
    ctx.clients.clear();
    for (const s of servers) s.closeAllConnections?.();
    await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  };
  return ctx;
}
