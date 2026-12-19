import path from 'node:path';
import { HOME } from '../core/project.js';
import { readJSON, writeJSON } from '../core/util.js';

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

export function register(root, port) {
  const all = read();
  all[root] = { port, pid: process.pid };
  writeJSON(file(), all);
}

export function unregister(root) {
  const all = read();
  if (all[root]?.pid === process.pid) delete all[root];
  writeJSON(file(), all);
}

/** The taste/ folders of the canvases running now. */
export const openRoots = () => Object.keys(read());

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
