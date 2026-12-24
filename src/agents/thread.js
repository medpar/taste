import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The chat an agent works from: its id, from the environment the agent gives
 * what it starts, and its title, from the agent's own record of its chats on
 * this computer. Only the title is taken from there.
 */

const FRESH = 30000; // a chat gets its name, or a better one, after it started
const TAIL = 256 << 10; // Claude Code repeats the title as the chat goes on, so it is near the end

const claudeDir = (env) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const codexDir = (env) => env.CODEX_HOME || path.join(os.homedir(), '.codex');

/** The end of a file, or all of a small one. */
function tail(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/** The last line for which `pick` finds a title. */
function lastTitle(text, pick) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/title|thread_name/i.test(lines[i])) continue;
    try {
      const t = pick(JSON.parse(lines[i]));
      if (t) return String(t).replace(/\s+/g, ' ').trim().slice(0, 120);
    } catch {} // the first line of a tail is cut
  }
  return null;
}

function claudeTitle(env, id) {
  const root = path.join(claudeDir(env), 'projects');
  const file = fs.readdirSync(root).map((d) => path.join(root, d, `${id}.jsonl`)).find((f) => fs.existsSync(f));
  return file ? lastTitle(tail(file), (o) => (o.type === 'custom-title' ? o.customTitle : o.type === 'ai-title' ? o.aiTitle || o.title : null)) : null;
}

const codexTitle = (env, id) => lastTitle(tail(path.join(codexDir(env), 'session_index.jsonl')), (o) => (o.id === id ? o.thread_name : null));

/** Answers `{id, title}` each time it is asked, or null for an agent that does not say which chat it is. */
export function threadOf(env = process.env) {
  const safe = (v) => (/^[\w-]{8,64}$/.test(v || '') ? v : null);
  const claude = safe(env.CLAUDE_CODE_SESSION_ID);
  const id = claude || safe(env.CODEX_THREAD_ID);
  let title = null;
  let at = 0;
  return () => {
    if (!id) return null;
    if (Date.now() - at > FRESH) {
      at = Date.now();
      try {
        title = (claude ? claudeTitle : codexTitle)(env, id) || title;
      } catch {} // no record of it here: the id says enough
    }
    return { id, title };
  };
}
