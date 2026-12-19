import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exists, mkdirp, readJSON, writeFile, writeJSON } from '../core/util.js';

/**
 * Registers the Taste MCP server with the coding agents on this machine.
 * Paths are absolute because desktop agents start without a shell PATH.
 */

const BIN = fileURLToPath(new URL('../../bin/taste.js', import.meta.url));
const COMMAND = process.execPath;
const ARGS = [BIN, 'mcp'];
const home = (...p) => path.join(os.homedir(), ...p);

function which(cmd) {
  for (const dir of [...(process.env.PATH || '').split(path.delimiter), home('.local/bin'), '/opt/homebrew/bin', '/usr/local/bin']) {
    if (dir && exists(path.join(dir, cmd))) return path.join(dir, cmd);
  }
  return null;
}

/** Adds the server to a JSON config that keeps MCP servers under `mcpServers`. */
function jsonConfig(file, entry = { command: COMMAND, args: ARGS }) {
  const data = readJSON(file, {}) || {};
  const before = JSON.stringify(data.mcpServers?.taste);
  data.mcpServers = { ...(data.mcpServers || {}), taste: entry };
  if (before === JSON.stringify(entry)) return 'already registered';
  mkdirp(path.dirname(file));
  writeJSON(file, data);
  return before ? 'updated' : 'registered';
}

const quote = (s) => JSON.stringify(s);

/** Whether a JSON config already lists the server. */
const listed = (file) => !!readJSON(file, {})?.mcpServers?.taste;

const AGENTS = [
  {
    name: 'Claude Code',
    present: () => which('claude') || exists(home('.claude.json')),
    install() {
      const claude = which('claude');
      if (!claude) return jsonConfig(home('.claude.json'), { type: 'stdio', command: COMMAND, args: ARGS });
      try {
        execFileSync(claude, ['mcp', 'remove', 'taste', '-s', 'user'], { stdio: 'ignore' });
      } catch {}
      execFileSync(claude, ['mcp', 'add', 'taste', '-s', 'user', '--', COMMAND, ...ARGS], { stdio: 'ignore' });
      return 'registered';
    },
    manual: `claude mcp add taste -s user -- ${COMMAND} ${ARGS.join(' ')}`,
    registered: () => listed(home('.claude.json')),
  },
  {
    name: 'Codex',
    present: () => which('codex') || exists(home('.codex')),
    install() {
      const file = home('.codex', 'config.toml');
      const block = `[mcp_servers.taste]\ncommand = ${quote(COMMAND)}\nargs = [${ARGS.map(quote).join(', ')}]\n`;
      const text = exists(file) ? fs.readFileSync(file, 'utf8') : '';
      // Replace our own table if it is there; leave every other line as it was.
      const re = /^\[mcp_servers\.taste\]\n(?:(?!\[).*\n?)*/m;
      const next = re.test(text) ? text.replace(re, block) : `${text.replace(/\n*$/, text ? '\n\n' : '')}${block}`;
      if (next === text) return 'already registered';
      mkdirp(path.dirname(file));
      writeFile(file, next);
      return re.test(text) ? 'updated' : 'registered';
    },
    registered: () => exists(home('.codex', 'config.toml')) && /^\[mcp_servers\.taste\]/m.test(fs.readFileSync(home('.codex', 'config.toml'), 'utf8')),
    manual: `add to ~/.codex/config.toml:\n    [mcp_servers.taste]\n    command = ${quote(COMMAND)}\n    args = [${ARGS.map(quote).join(', ')}]`,
  },
  {
    name: 'Gemini CLI',
    present: () => exists(home('.gemini')),
    install: () => jsonConfig(home('.gemini', 'settings.json')),
    registered: () => listed(home('.gemini', 'settings.json')),
    manual: 'add "taste" under mcpServers in ~/.gemini/settings.json',
  },
  {
    name: 'Antigravity',
    present: () => exists(home('.gemini', 'antigravity')),
    install: () => jsonConfig(home('.gemini', 'antigravity', 'mcp_config.json')),
    registered: () => listed(home('.gemini', 'antigravity', 'mcp_config.json')),
    manual: 'add "taste" under mcpServers in ~/.gemini/antigravity/mcp_config.json',
  },
  {
    name: 'Cursor',
    present: () => exists(home('.cursor')),
    install: () => jsonConfig(home('.cursor', 'mcp.json')),
    registered: () => listed(home('.cursor', 'mcp.json')),
    manual: 'add "taste" under mcpServers in ~/.cursor/mcp.json',
  },
];

/** The agents on this machine and whether each one has Taste, for the dashboard's settings. */
export function agentList() {
  return AGENTS.map((a) => {
    let registered = false;
    try {
      registered = !!a.registered();
    } catch {}
    return { name: a.name, present: !!a.present(), registered };
  });
}

/** Registers Taste with one agent. */
export function connectAgent(name) {
  const a = AGENTS.find((x) => x.name === name);
  if (!a) throw new Error(`No agent called ${name}.`);
  return a.install();
}

export function agents(action = 'print') {
  const json = JSON.stringify({ mcpServers: { taste: { command: COMMAND, args: ARGS } } }, null, 2);
  if (action === 'print') {
    return [
      'Taste speaks MCP over stdio. Any agent that supports MCP can use it with this entry:',
      '',
      json,
      '',
      ...AGENTS.map((a) => `${a.name}: ${a.manual}`),
      '',
      'Agents without MCP can use the CLI directly: `taste status`, `taste comments`, `taste guide`.',
      'Run `taste agents install` to register it with every agent found on this machine.',
    ].join('\n');
  }
  if (action !== 'install') throw new Error('Use `taste agents install` or `taste agents print`.');
  const lines = [];
  for (const a of AGENTS) {
    if (!a.present()) {
      lines.push(`${a.name}: not found, skipped`);
      continue;
    }
    try {
      lines.push(`${a.name}: ${a.install()}`);
    } catch (e) {
      lines.push(`${a.name}: failed (${e.message.split('\n')[0]}). By hand: ${a.manual}`);
    }
  }
  lines.push('', 'Restart an agent that is already running so it picks the server up.');
  return lines.join('\n');
}
