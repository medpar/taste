import os from 'node:os';
import { threadOf } from './thread.js';

/** Which agent this is, and the app it runs in, as the canvas names them. */

const NAMES = [
  [/claude[-_ ]?code/i, 'Claude Code'],
  [/^claude/i, 'Claude'],
  [/codex/i, 'Codex'],
  [/cursor/i, 'Cursor'],
  [/antigravity/i, 'Antigravity'],
  [/gemini/i, 'Gemini'],
];

/** The name of an MCP client, from what it says when it connects. */
export function nameOf(client = {}) {
  const said = String(client.title || client.name || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 40);
  return NAMES.find(([re]) => re.test(client.name || '') || re.test(said))?.[1] || said || 'Your agent';
}

const APPS = [
  [/t3code/i, 'T3 Code'],
  [/claudefordesktop/i, 'Claude app'],
  [/todesktop\.230313mzl4w4u92|cursor/i, 'Cursor'],
  [/antigravity/i, 'Antigravity'],
  [/VSCode|^vscode/i, 'VS Code'],
  [/iterm/i, 'iTerm'],
  [/ghostty/i, 'Ghostty'],
  [/warp/i, 'Warp'],
  [/wezterm/i, 'WezTerm'],
  [/kitty/i, 'kitty'],
  [/zed/i, 'Zed'],
  [/apple[._]terminal/i, 'Terminal'],
  [/^tmux/i, 'tmux'],
];

/** The app the agent was started from: what macOS says opened it, else the terminal. */
export const appOf = (env = process.env) => [env.__CFBundleIdentifier, env.TERM_PROGRAM].map((v) => v && APPS.find(([re]) => re.test(v))?.[1]).find(Boolean) || null;

/** What macOS calls that app, to bring it to the front; null for one Taste does not know. */
export const bundleOf = (env = process.env) => (/^[\w.-]+$/.test(env.__CFBundleIdentifier || '') && appOf({ __CFBundleIdentifier: env.__CFBundleIdentifier }) ? env.__CFBundleIdentifier : null);

export function folder(dir = process.cwd()) {
  const home = os.homedir();
  return dir === home || dir.startsWith(`${home}/`) ? `~${dir.slice(home.length)}` : dir;
}

/** The agent whose shell runs this command, from what it leaves in the environment. */
export function shellAgent(env = process.env) {
  const agent = env.CLAUDECODE ? 'Claude Code' : env.CODEX_THREAD_ID || env.CODEX_SANDBOX || env.CODEX_CI ? 'Codex' : env.CURSOR_AGENT ? 'Cursor' : env.GEMINI_CLI ? 'Gemini' : 'Your agent';
  const session = String(env.CLAUDE_CODE_SESSION_ID || env.CODEX_THREAD_ID || '').replace(/\W/g, '').slice(-8);
  return { key: ['cli', agent.toLowerCase().replace(/\W+/g, '-'), session].filter(Boolean).join('-'), pid: null, agent, app: appOf(env), bundle: bundleOf(env), cwd: folder(), via: 'cli', thread: threadOf(env) };
}
