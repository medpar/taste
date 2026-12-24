import { stepOf } from '../agents/steps.js';
import { listComments } from '../core/comments.js';
import { scan } from '../core/project.js';
import { atWork, rests, steps } from '../core/sessions.js';
import { working } from './edit.js';

/**
 * Tells the canvas what an agent is doing, from the tool it just called. An
 * agent that only looks around is not shown until it takes comments or
 * changes something.
 */

const LOOKS = /^taste_(?:status|guide|projects|open|comments|references|components|tokens|selection|tree|children|node_info|find|code|styles|fonts|image|screenshot|export|changes|trash|sync)$/;
/** These read or write, depending on what they are given. */
const CHANGES = { taste_brief: (a) => a.text !== undefined, taste_history: (a) => !!a.restore, taste_tokens: (a) => !!a.action && !['list', 'lint', 'export'].includes(a.action) };

let items = [];
let read = { root: null, at: 0 };
const marked = new Map(); // project root -> the screen shown as worked on last

function screens(project) {
  if (read.root !== project.root || Date.now() - read.at > 1000) {
    items = scan(project).flatMap((p) => p.items);
    read = { root: project.root, at: Date.now() };
  }
  return items;
}

export function report(project, tool, args = {}) {
  if (tool === 'taste_wait') return;
  if (tool === 'taste_finish') return void (marked.delete(project.root), rests(project));
  const begins = CHANGES[tool] ? CHANGES[tool](args) : !LOOKS.test(tool);
  if (!begins && !atWork(project)) return;
  const s = stepOf(screens(project), { tool, input: args });
  if (!s) return;
  // Answering a comment happens on its screen.
  const id = [].concat(args.ids || args.id || [])[0];
  const screen = s.screen || (tool === 'taste_comment_update' && listComments(project, { status: 'all' }).find((c) => c.id === id)?.item) || null;
  if (steps(project, { text: s.text, screen }, { begins }) && screen && marked.get(project.root) !== screen) {
    // It works on one screen at a time: the light goes where it goes.
    const was = marked.get(project.root);
    marked.set(project.root, screen);
    if (was) working(project, [was], false);
    working(project, [screen]);
  }
}

/** Shell commands that say what the agent does, as the tools they match. */
const COMMANDS = { shot: 'taste_screenshot', inspect: 'taste_tree', address: 'taste_comment_update', reply: 'taste_comment_update', variants: 'taste_variants', variant: 'taste_variants', fork: 'taste_fork', sync: 'taste_sync', changes: 'taste_changes' };

/** The same from the shell, for an agent that took comments with `taste wait`. */
export function reportCommand(project, cmd, args) {
  if (cmd === 'tool') {
    let input = {};
    try {
      input = JSON.parse(args.slice(1).join(' '));
    } catch {}
    return report(project, `taste_${String(args[0]).replace(/^taste_/, '')}`, input);
  }
  if (COMMANDS[cmd]) report(project, COMMANDS[cmd], { item: args[0], ids: args[0] });
}
