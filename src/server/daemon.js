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

export function register(root, port) {
  const all = readJSON(file(), {}) || {};
  all[root] = { port, pid: process.pid };
  writeJSON(file(), all);
}

export function unregister(root) {
  const all = readJSON(file(), {}) || {};
  if (all[root]?.pid === process.pid) {
    delete all[root];
    writeJSON(file(), all);
  }
}

/** The URL of the canvas already serving `root`, or null. */
export async function running(root) {
  const entry = (readJSON(file(), {}) || {})[root];
  if (!entry || !alive(entry.pid)) return null;
  const url = `http://127.0.0.1:${entry.port}`;
  try {
    const r = await fetch(`${url}/api/ping`, { signal: AbortSignal.timeout(1200) });
    const body = await r.json();
    return body.root === root ? url : null;
  } catch {
    return null;
  }
}
