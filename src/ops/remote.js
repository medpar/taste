import { TasteError } from '../core/util.js';
import { running } from '../server/daemon.js';
import { startServer } from '../server/index.js';

/**
 * Runs `fn(url)` against the canvas server of a project: the one that is
 * already open, or a short-lived one started for this call. Work that needs
 * Chrome goes through here, so there is only ever one browser per project.
 */
export async function withServer(project, fn) {
  const url = await running(project.root);
  if (url) return fn(url, true);
  if (keep) return fn((await kept(project)).url, false);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  try {
    return await fn(ctx.url, false);
  } finally {
    await ctx.close();
  }
}

/**
 * A long-running caller (the MCP server) keeps its short-lived canvas open
 * between calls, so a run of node tools starts Chrome once. It closes after
 * a minute without calls.
 */
let keep = false;
const servers = new Map();
const IDLE = 60 * 1000;

export const keepServers = (on = true) => (keep = on);

async function kept(project) {
  let entry = servers.get(project.root);
  if (!entry) {
    const ctx = startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
    entry = { ctx };
    servers.set(project.root, entry);
    ctx.catch(() => {
      if (servers.get(project.root) === entry) {
        clearTimeout(entry.timer);
        servers.delete(project.root);
      }
    });
  }
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    servers.delete(project.root);
    entry.ctx.then((c) => c.close()).catch(() => {});
  }, IDLE);
  entry.timer.unref?.();
  return entry.ctx;
}

/** Runs `fn(url)` only when a canvas is open for the project: for notices that mean nothing without one. */
export async function ifOpen(project, fn) {
  const url = await running(project.root);
  return url ? fn(url) : null;
}

export async function call(url, method, route, body) {
  const r = await fetch(url + route, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new TasteError(data.error || `${method} ${route} failed (${r.status}).`);
  return data;
}

/** Closes the canvases kept open by `keepServers`, when the caller exits. */
export async function closeServers() {
  const all = [...servers.values()];
  servers.clear();
  await Promise.all(all.map((e) => (clearTimeout(e.timer), e.ctx.then((c) => c.close()).catch(() => {}))));
}
