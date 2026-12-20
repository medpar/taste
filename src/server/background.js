import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copiesOn, readAccount } from '../core/account.js';
import { HOME } from '../core/project.js';
import { readJSON } from '../core/util.js';

/**
 * Starting the background sync (sync.js): one process for the whole computer,
 * which keeps the cloud copy of every project no canvas has open. Whatever
 * starts Taste (the app, a canvas, an agent's MCP server, `taste account`)
 * makes sure it runs (`taste copies` with no flag, where none runs); it stops
 * by itself when you sign out or turn cloud copies off.
 */

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bin/taste.js');
export const lockFile = () => path.join(HOME, 'sync.lock');
export const stateFile = () => path.join(HOME, 'sync.json');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The pid of the background sync, or null when it is not running. */
export function syncPid() {
  const pid = Number(fs.readFileSync(lockFile(), 'utf8').trim() || 0) || 0;
  return pid && alive(pid) ? pid : null;
}
const running = () => {
  try {
    return syncPid();
  } catch {
    return null;
  }
};

/** What the background sync reports: `{pid, projects: {repo: {name, status, error, syncedAt}}}`, or null. */
export function syncState() {
  const pid = running();
  if (!pid) return null;
  const s = readJSON(stateFile(), {}) || {};
  return { pid, projects: s.pid === pid ? s.projects || {} : {} };
}

/** Starts the background sync when Taste keeps cloud copies and it is not running yet. */
export function ensureSync() {
  const a = readAccount();
  // An account from before Taste asked the relay whether you own it: the sync finds out, and ends if not.
  if (process.env.TASTE_NO_SYNC || !a || !(copiesOn(a) || a.owner === undefined) || running()) return false;
  try {
    spawn(process.execPath, [BIN, 'copies', '--quiet'], { detached: true, stdio: 'ignore', cwd: HOME }).unref();
    return true;
  } catch {
    return false;
  }
}

/** Stops it, for `taste copies --stop`. */
export function stopSync() {
  const pid = running();
  if (pid) process.kill(pid, 'SIGTERM');
  return pid;
}
