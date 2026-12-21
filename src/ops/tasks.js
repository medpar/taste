import { TasteError } from '../core/util.js';
import { background, running } from '../server/daemon.js';
import { call } from './remote.js';

/**
 * `taste ask` and `taste tasks`: the canvas's Ask bar from the terminal. The
 * canvas's server runs the agents, so one is started if none is open.
 */

const server = async (project) => (await running(project.root)) || background(project);

const line = (t) => {
  const about = t.targets.map((x) => x.title).join(', ');
  const said = t.error || t.reply?.split('\n').find((l) => l.trim()) || t.last?.text || '';
  return `${t.id}  ${t.undone ? 'undone' : t.status}  ${t.agent}${t.model ? ` ${t.model}` : ''}${about ? `  on ${about}` : ''}\n    ${(t.prompt || `${t.comments?.length || 0} comments`).split('\n')[0].slice(0, 100)}${said ? `\n    ${said.slice(0, 160)}` : ''}`;
};

export async function ask(project, { prompt, on = [], agent, model, code, directions, each }) {
  // An agent that hands its own task to another one could go on forever.
  if (process.env.TASTE_TASK) throw new TasteError('You are working on a task from the canvas already: do it yourself instead of asking another agent.');
  if (!prompt?.trim()) throw new TasteError('Usage: taste ask "what to do" [--on <item>] [--agent claude|codex] [--model <name>] [--code] [--directions 3]');
  const url = await server(project);
  const { agents } = await call(url, 'GET', '/api/agents');
  if (!agents.length) throw new TasteError('No agent to ask. Install Claude Code or Codex on this computer first.');
  const { tasks } = await call(url, 'POST', '/api/tasks', { prompt, agent: agent || agents[0].id, model, scope: code ? 'code' : 'designs', targets: on.map((id) => ({ id })), directions: +directions || undefined, each });
  return [`Started ${tasks.length === 1 ? tasks[0].id : tasks.map((t) => t.id).join(', ')}. Follow ${tasks.length === 1 ? 'it' : 'them'} on the canvas or with \`taste tasks\`.`, ...tasks.map(line)].join('\n');
}

export async function tasks(project, { stop, undo, redo, json }) {
  if ((stop || undo || redo) && process.env.TASTE_TASK) throw new TasteError('Tasks are stopped and undone by the person, not from inside one.');
  const url = await server(project);
  if (stop) return line((await call(url, 'POST', '/api/tasks/stop', { id: stop })).task);
  if (undo || redo) return line((await call(url, 'POST', '/api/tasks/undo', { id: undo || redo, redo: !!redo })).task);
  const { tasks: all } = await call(url, 'GET', '/api/tasks');
  if (json) return JSON.stringify(all, null, 2);
  return all.length ? all.map(line).join('\n') : 'No tasks yet. Ask with `taste ask "…"`, or press A on the canvas.';
}
