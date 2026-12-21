import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as home from '../core/home.js';
import { describeTabs, projectPages, writeTabs } from '../core/tabs.js';
import { HOME, loadProject } from '../core/project.js';
import { TasteError, isInside } from '../core/util.js';
import { agentList, connectAgent } from '../agents/install.js';
import { background, running } from './daemon.js';
import { notFound, readJson, send, sendFile, sendJson } from './respond.js';
import { accountApi, accountDone } from './account.js';
import { ensureSync } from './background.js';

/**
 * The dashboard: your designs, their covers, and settings. `taste home` serves
 * it on its own, and every canvas serves it at /home too, so a canvas can go
 * back to it. Opening a design starts or finds that project's own canvas.
 * The split view (/split) rides along for the same reason.
 */

const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../ui');
const HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const VERSION = JSON.parse(fs.readFileSync(path.resolve(UI, '../package.json'), 'utf8')).version;

async function api(req, url) {
  const p = url.pathname;
  const body = req.method === 'GET' ? {} : await readJson(req);
  if (p === '/api/home' && req.method === 'GET') {
    return { designs: home.designs(), version: VERSION, platform: process.platform, store: HOME.replace(process.env.HOME || '~', '~') };
  }
  if (p === '/api/home/designs') {
    if (req.method === 'POST') return { repo: home.add(body.path, { create: !!body.create, name: body.name }) };
    // One design is `repo`; several picked at once are `repos`.
    const repos = Array.isArray(body.repos) ? body.repos.map(String) : body.repo;
    if (req.method === 'PATCH') return home.archive(repos, !!body.archived), { ok: true };
    if (req.method === 'DELETE') return body.trash ? { trash: home.trash(repos) } : (home.forget(repos), { ok: true });
  }
  if (p === '/api/home/open' && req.method === 'POST') {
    const project = loadProject(path.join(home.repoOf(body.repo), 'taste'));
    home.remember(project.repo);
    return { url: (await running(project.root)) || (await background(project)) };
  }
  // The tab row every canvas shows: the pages open across projects.
  if (p === '/api/home/tabs') {
    if (req.method === 'PUT') return writeTabs(body), { ok: true };
    return describeTabs();
  }
  if (p === '/api/home/pages' && req.method === 'GET') {
    const repo = home.repoOf(url.searchParams.get('repo') || '');
    if (!home.knows(repo)) throw new TasteError(`Taste does not know ${repo}.`);
    return projectPages(repo);
  }
  if (p === '/api/home/reveal' && req.method === 'POST') {
    if (process.platform !== 'darwin') throw new TasteError('Showing a folder works on macOS only.');
    spawn('open', ['-R', path.join(home.repoOf(body.repo), 'taste')], { stdio: 'ignore', detached: true }).unref();
    return { ok: true };
  }
  if (p === '/api/home/agents') {
    if (req.method === 'POST') return { result: connectAgent(body.name), agents: agentList() };
    return { agents: agentList() };
  }
  if (p.startsWith('/api/home/account') || p === '/api/home/shared') return accountApi(req, url, body);
  return undefined;
}

/** Whether a path belongs to the dashboard. The caller has checked the host and the origin. */
export const isHomePath = (p) => p === '/home' || p === '/split' || p === '/home/cover' || p === '/home/account/done' || p.startsWith('/api/home');

/** Answers a dashboard request: its page, its covers and its API. */
export async function handleHome(req, res, url) {
  const p = url.pathname;
  if (p.startsWith('/api/home')) {
    try {
      const out = await api(req, url);
      return out === undefined ? notFound(res) : sendJson(req, res, out);
    } catch (e) {
      return sendJson(req, res, { error: e.message }, e instanceof TasteError || e.code ? 400 : 500);
    }
  }
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  if (p === '/home/account/done') return accountDone(req, res, url);
  // Tabs side by side: the row, and each pane a project's own canvas in a frame.
  if (p === '/split') return sendFile(req, res, path.join(UI, 'split.html'));
  if (p === '/home/cover') {
    const f = home.coverFile(url.searchParams.get('repo') || '', url.searchParams.get('id') || '');
    return f ? sendFile(req, res, f, { 'cache-control': 'max-age=3600' }) : notFound(res);
  }
  return sendFile(req, res, path.join(UI, 'home.html'));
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
  if (req.method !== 'GET' && origin) {
    let ok = false;
    try {
      const u = new URL(origin);
      ok = HOSTS.has(u.hostname) && u.port === String(ctx.port);
    } catch {}
    if (!ok) return send(res, 403, 'Forbidden');
  }

  if (p === '/' || isHomePath(p)) return handleHome(req, res, url);
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  if (p.startsWith('/ui/')) {
    const abs = path.join(UI, p.slice(4));
    return isInside(UI, abs) ? sendFile(req, res, abs) : notFound(res);
  }
  return notFound(res);
}

/** Starts the dashboard server. Resolves with `{url, close}`. */
export async function startHome({ port = 4650 } = {}) {
  ensureSync();
  const ctx = { port: 0 };
  const server = http.createServer((req, res) => handle(ctx, req, res).catch((e) => (res.headersSent ? res.end() : send(res, 500, e.message))));
  ctx.port = await new Promise((resolve, reject) => {
    let p = port;
    server.on('error', (e) => (e.code === 'EADDRINUSE' && p && p < port + 20 ? server.listen(++p, '127.0.0.1') : reject(e)));
    server.on('listening', () => resolve(server.address().port));
    server.listen(p, '127.0.0.1');
  });
  return {
    url: `http://127.0.0.1:${ctx.port}`,
    close: () => {
      server.closeAllConnections?.();
      return new Promise((r) => server.close(r));
    },
  };
}
