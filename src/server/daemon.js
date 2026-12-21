import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME } from '../core/project.js';
import { TasteError, readJSON, writeJSON } from '../core/util.js';

/** A small registry of running canvases, so the CLI can reuse one instead of starting Chrome twice. */
const file = () => path.join(HOME, 'servers.json');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The registry without the entries of canvases that are gone (one that was killed never says goodbye). */
function read() {
  const all = readJSON(file(), {}) || {};
  for (const [root, entry] of Object.entries(all)) if (!alive(entry?.pid)) delete all[root];
  return all;
}

export function register(root, port, drafts) {
  const all = read();
  // `syncs`: this canvas keeps its project's cloud copy, so the background sync leaves it alone.
  all[root] = { port, drafts, pid: process.pid, syncs: true };
  writeJSON(file(), all);
}

export function unregister(root) {
  const all = read();
  if (all[root]?.pid === process.pid) delete all[root];
  writeJSON(file(), all);
}

/** The taste/ folders of the canvases running now. */
export const openRoots = () => Object.keys(read());

/** Those whose canvas keeps the cloud copy itself (older ones did not). */
export const syncingRoots = () => Object.entries(read()).filter(([, e]) => e.syncs).map(([root]) => root);

/** The ports the drafts of every canvas load from (origins.js). */
export const canvasDrafts = () => Object.values(read()).map((e) => e.drafts).filter(Boolean);

/** The URL of the canvas already serving `root`, or null. */
export async function running(root) {
  const entry = read()[root];
  if (!entry) return null;
  const url = `http://127.0.0.1:${entry.port}`;
  try {
    const r = await fetch(`${url}/api/ping`, { signal: AbortSignal.timeout(1200) });
    const body = await r.json();
    return body.root === root ? url : null;
  } catch {
    return null;
  }
}

/**
 * Starts the canvas server of a project on its own, apart from this process, and answers with its URL.
 * It leaves by itself once no window has been connected for a while.
 */
export async function background(project) {
  const cli = fileURLToPath(new URL('../../bin/taste.js', import.meta.url));
  spawn(process.execPath, [cli, 'serve', '--project', project.repo, '--port', '0', '--exit-when-idle'], { stdio: 'ignore', detached: true, cwd: project.repo }).unref();
  for (let waited = 0; waited < 10000; waited += 100) {
    await new Promise((r) => setTimeout(r, 100));
    const url = await running(project.root);
    if (url) return url;
  }
  throw new TasteError('The canvas server did not start. Run `taste serve` to see why.');
}
