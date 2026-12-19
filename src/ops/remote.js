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
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  try {
    return await fn(ctx.url, false);
  } finally {
    await ctx.close();
  }
}

export async function call(url, method, route, body) {
  const r = await fetch(url + route, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new TasteError(data.error || `${method} ${route} failed (${r.status}).`);
  return data;
}
