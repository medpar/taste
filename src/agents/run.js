import { realpathSync } from 'node:fs';
import path from 'node:path';
import { TasteError } from '../core/util.js';
import { toolDirs, which } from '../core/which.js';
import { ARGS, COMMAND } from './install.js';

/**
 * The agents the canvas can start by itself: how each is run without a
 * terminal, and what its JSON output means. Every run gets the Taste tools,
 * and by default may write to taste/ and nowhere else.
 */

/** The server is told which task it works for: the canvas shows it as that task, not as one more agent. */
const mcp = (task) => JSON.stringify({ mcpServers: { taste: { command: COMMAND, args: ARGS, env: { TASTE_TASK: task } } } });
/** Waiting for the person makes no sense in a run they started; neither does asking them. */
const NOT_HERE = ['mcp__taste__taste_wait', 'mcp__taste__taste_open', 'AskUserQuestion'];

/** The taste/ folder as it is named and, behind a link, as it really is. */
const here = (project) => [...new Set([project.root, realpathSync(project.root)])].map((d) => d.split(path.sep).join('/'));

const claude = {
  id: 'claude',
  name: 'Claude Code',
  bin: 'claude',
  models: [
    { id: 'opus', name: 'Opus' },
    { id: 'sonnet', name: 'Sonnet' },
    { id: 'haiku', name: 'Haiku' },
    { id: 'fable', name: 'Fable' },
  ],
  args(project, { id, model, scope, session }) {
    // Absolute, so the rule still fits after the agent moves to another folder.
    const only = scope === 'code' ? [] : here(project).flatMap((d) => [`Edit(/${d}/**)`, `Write(/${d}/**)`]);
    return [
      '-p',
      ...['--output-format', 'stream-json', '--verbose'],
      ...['--strict-mcp-config', '--mcp-config', mcp(id)],
      ...['--permission-mode', scope === 'code' ? 'acceptEdits' : 'default'],
      ...['--allowedTools', 'mcp__taste', 'Read', 'Glob', 'Grep', ...only],
      ...['--disallowedTools', ...NOT_HERE],
      ...(model ? ['--model', model] : []),
      ...(session ? ['--resume', session] : []),
    ];
  },
  cwd: (project) => project.repo,
  read(e) {
    if (e.type === 'system' && e.subtype === 'init') return { session: e.session_id };
    if (e.type === 'assistant' && !e.parent_tool_use_id) {
      const parts = Array.isArray(e.message?.content) ? e.message.content : [];
      const steps = [];
      for (const c of parts) {
        if (c.type === 'tool_use') steps.push({ tool: c.name, input: c.input || {} });
        else if (c.type === 'text' && c.text?.trim()) steps.push({ say: c.text.trim() });
      }
      return { steps };
    }
    if (e.type === 'result') return e.is_error || e.subtype !== 'success' ? { error: e.result || (e.errors || []).join(' ') || 'Claude Code stopped before it finished.' } : { reply: e.result, session: e.session_id };
    return null;
  },
};

const toml = (v) => JSON.stringify(v);

const codex = {
  id: 'codex',
  name: 'Codex',
  bin: 'codex',
  models: [],
  args(project, { id, model, scope, session }) {
    // The sandbox lets Codex write inside its working folder only, so that folder is what it may change.
    const opts = [
      '--json',
      '--skip-git-repo-check',
      ...['-c', `sandbox_mode=${toml('workspace-write')}`],
      ...['-c', `approval_policy=${toml('never')}`],
      ...['-c', `mcp_servers.taste.command=${toml(COMMAND)}`],
      ...['-c', `mcp_servers.taste.args=${toml(ARGS)}`],
      ...['-c', `mcp_servers.taste.env.TASTE_TASK=${toml(id)}`],
      ...['-c', `mcp_servers.taste.default_tools_approval_mode=${toml('approve')}`],
      ...['-c', `mcp_servers.taste.disabled_tools=${toml(['taste_wait', 'taste_open'])}`],
      ...(model ? ['-m', model] : []),
    ];
    return session ? ['exec', 'resume', ...opts, session, '-'] : ['exec', ...opts, '-'];
  },
  cwd: (project, { scope }) => (scope === 'code' ? project.repo : project.root),
  read(e) {
    if (e.type === 'thread.started') return { session: e.thread_id };
    if (e.type === 'item.started' || e.type === 'item.completed') {
      const it = e.item || {};
      const done = e.type === 'item.completed';
      if (it.type === 'agent_message' && done) return { steps: [{ say: it.text }], reply: it.text };
      if (it.type === 'mcp_tool_call' && !done) return { steps: [{ tool: `mcp__${it.server}__${it.tool}`, input: it.arguments || {} }] };
      if (it.type === 'command_execution' && !done) return { steps: [{ tool: 'Bash', input: { command: it.command } }] };
      if (it.type === 'file_change' && done) return { steps: (it.changes || []).map((c) => ({ tool: 'Edit', input: { file_path: c.path } })) };
      return null;
    }
    if (e.type === 'turn.failed') return { error: e.error?.message || 'Codex stopped before it finished.' };
    if (e.type === 'error') return { error: e.message, soft: true };
    return null;
  },
};

const ALL = [claude, codex];

/** An agent's name, from the id a task keeps. */
export const agentName = (id) => ALL.find((a) => a.id === id)?.name || 'Your agent';

/** The agents found on this computer, for the picker. */
export const runnable = () => ALL.filter((a) => which(a.bin)).map(({ id, name, models }) => ({ id, name, models }));

/** Everything needed to start one: the command, its arguments, folder and environment, and how to read what it prints. */
export function launchOf(project, task) {
  const a = ALL.find((x) => x.id === task.agent);
  const cmd = a && which(a.bin);
  if (!cmd) throw new TasteError(a ? `${a.name} is not installed on this computer.` : `Taste cannot start "${task.agent}".`);
  const env = { ...process.env, TASTE_PROJECT: project.repo, TASTE_TASK: task.id, PATH: [path.dirname(cmd), path.dirname(process.execPath), ...toolDirs()].join(path.delimiter) };
  // A canvas started from inside an agent must not look like that agent to the one it starts.
  if (env.CLAUDECODE) for (const k of Object.keys(env)) if (/^CLAUDE/.test(k) && !/^CLAUDE_(?:CONFIG_DIR|CODE_OAUTH_TOKEN|CODE_USE_)/.test(k)) delete env[k];
  return { cmd, args: a.args(project, task), cwd: a.cwd(project, task), env, read: a.read, name: a.name };
}
