import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exists } from './util.js';

const home = (...p) => path.join(os.homedir(), ...p);

/** Where command-line tools live. The Mac app starts without the shell's PATH, so the usual folders are named here. */
export function toolDirs() {
  let nvm = [];
  try {
    nvm = fs.readdirSync(home('.nvm/versions/node')).sort().reverse().map((v) => home('.nvm/versions/node', v, 'bin'));
  } catch {}
  return [...new Set([...(process.env.PATH || '').split(path.delimiter), home('.local/bin'), home('.claude/local'), '/opt/homebrew/bin', '/usr/local/bin', home('.bun/bin'), home('.volta/bin'), home('.npm-global/bin'), ...nvm].filter(Boolean))];
}

/** The full path of a command, or null. */
export const which = (cmd) => toolDirs().map((dir) => path.join(dir, cmd)).find(exists) || null;
