import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TasteError } from '../core/util.js';

const HELP = `taste: a design canvas your coding agents can read and write

  taste init [--name <name>]         create taste/ in this project
  taste open [--browser]             open the canvas: the Mac app if installed, else a browser tab
  taste serve [--port 4600]          run the canvas server in the foreground
  taste home [--no-open]             your designs: every project opened here, to
                                     open, archive or delete, and settings. Also
                                     what \`taste open\` shows outside a project

  taste status                       pages, screens and comment counts
  taste comments [--status open|addressed|closed|all] [--page <p>] [--json]
  taste changes [item] [--since ref] what changed in the designs since a commit
                                     (HEAD by default), with a diff of each screen
  taste variant <item> ["label"...] [--count n]
                                     variants of a screen, in a row below it, one
                                     per label: each tries one direction
  taste keep <variant>               keep one: it replaces the original
  taste history <item> [version] [--restore]
                                     earlier versions of a screen; print or restore one
  taste address <id...> "note"       mark comments as done, saying what changed
  taste reply <id> "text"            reply without changing the status
  taste close <id...>                accept comments (the reviewer's step)
  taste reopen <id...> ["note"]      send comments back
  taste comment <item> "text"        leave a note for the reviewer on a screen
  taste wait [--timeout s]           listen for the comments the person sends from
                                     the canvas; prints them and exits (run it in
                                     the background and run it again after)
  taste send [id...] [--note "..."]  what the canvas's Send button does

  taste ask "what to do" [--on <item>] [--agent claude|codex] [--model <name>]
            [--code] [--directions 3]
                                     give a task to an agent on this computer;
                                     --code lets it change the app too
  taste tasks [--stop <id>] [--undo <id>] [--json]
                                     the tasks agents are on, and how they ended

  taste shot <item|page> [--scale 2] [--out file.png] [--selector ".card"]
  taste inspect <item> [selector] [--depth 6]
                                     the layer tree of a screen, or one element's
                                     computed styles and the tokens they match
  taste export <item|page> [--format png|pdf] [--scale 2]
                                     save to ~/Downloads/Taste
  taste sync [page]                  capture live screens again, list changes
  taste fork <live item> [--as name] make an editable draft from a live screen
  taste add page <title>
  taste add live <page> <route|url> [--source s] [--width 390] [--name n]
  taste add note <page> "text"
  taste discover [--page screens]    a live screen for every Next.js route
  taste tidy [page] [--by-name]      close the gaps between screens, row by row
  taste refs [page]                  reference images, notes and the brief
  taste brief [page] [--set "..."]   a page's brief: what it is for and the
                                     direction; --set writes it
  taste selection                    what is selected on the canvas
  taste share                        whether the project is shared, and its links
  taste share --start [--name n]     share it through your relay (set in Share)
  taste share --new comment|edit|both  new links; the old ones stop working
  taste share --stop                 turn both links off
  taste account                      who you are signed in as, for sharing
  taste account --sign-in [--relay <address>]
                                     sign in with a code sent to your email
  taste account --sign-out           sign out on this computer
  taste copies [--on | --off | --stop]
                                     the private cloud copy of every project, on
                                     your relay: how each is doing; turn them on
                                     or off (off deletes the copies)

  taste tokens [--group color]       list tokens
  taste tokens set <--name> <value> [--scope ".dark"] [--set s]
  taste tokens rename <--old> <--new>  also in every screen and stylesheet in taste/
  taste tokens rm <--name>
  taste tokens import <file|url> [--set s] [--replace]
  taste tokens export [--format css|tailwind|dtcg|design-md|json] [--write|--out f]
  taste tokens lint                  contrast, duplicates, literals, unused

  taste tools [name]                 every tool the MCP has, or one tool's arguments
  taste tool <name> ['{json}']       run an MCP tool, such as
                                     taste tool taste_tree '{"items":["home"]}'
                                     (or pass arguments as --key value)

  taste guide [--write]              the agent guide for this project
  taste mcp                          run the MCP server on stdio
  taste agents [install|print]       register the MCP with your coding agents
  taste login <url>                  sign in to an app once, for live screens

  Every command accepts --project <dir>. Items are named <page>/<file>;
  a unique part of the name is enough.`;

const BOOLEAN = new Set(['by-name', 'json', 'restore', 'replace', 'write', 'full-page', 'help', 'no-open', 'no-pointer', 'strict-port', 'all', 'browser', 'exit-with-parent', 'exit-when-idle', 'start', 'stop', 'sign-in', 'sign-out', 'quiet', 'on', 'off', 'run', 'code', 'each']);

/** Flags that take a value for these commands and none for the others. */
const VALUED = { ask: ['on'], tasks: ['stop'] };

/** Splits argv into positionals and --flags. A token name such as --p-chrome is a positional when it follows `set` or `rm`. */
function parse(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const tokenName = (pos[0] === 'tokens' && ['set', 'rm', 'rename'].includes(pos[1]) && pos.length === 2) || (pos[0] === 'tokens' && pos[1] === 'rename' && pos.length === 3) || (pos[0] === 'tokens' && pos[1] === 'set' && pos.length === 3 && a.startsWith('--') && !['--scope', '--set', '--type'].includes(a));
    if (a.startsWith('--') && a.length > 2 && !tokenName) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      // --add may be given more than once.
      const set = (val) => (flags[k] = k === 'add' && typeof flags[k] === 'string' ? [].concat(flags[k], val) : k === 'add' && Array.isArray(flags[k]) ? [...flags[k], val] : val);
      if (v !== undefined) set(v);
      else if ((BOOLEAN.has(k) && !VALUED[pos[0]]?.includes(k)) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) flags[k] = true;
      else set(argv[++i]);
    } else pos.push(a);
  }
  return { pos, flags };
}

const isId = (s) => /^#?c?\d+$/i.test(s);

/** Splits "c1 c2 the note" into ids and the trailing text. */
function idsAndText(args) {
  const ids = [];
  let i = 0;
  while (i < args.length && isId(args[i])) ids.push(args[i++]);
  return { ids, text: args.slice(i).join(' ') };
}

async function run(argv) {
  const { pos, flags } = parse(argv);
  const [cmd, ...args] = pos;
  if (!cmd || cmd === 'help' || flags.help) return HELP;
  if (cmd === 'version' || cmd === '--version') return JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'), 'utf8')).version;

  if (cmd === 'init') {
    const { init } = await import('../core/init.js');
    const { done } = init(path.resolve(flags.project || '.'), { name: flags.name, pointer: !flags['no-pointer'] });
    return [...done, '', 'Next: `taste open` to see the canvas, `taste agents install` to connect your agents.'].join('\n');
  }
  if (cmd === 'mcp') return (await import('../mcp/server.js')).serve(flags.project);
  if (cmd === 'agents') return (await import('../agents/install.js')).agents(args[0] || 'print');
  if (cmd === 'login') return (await import('./serve.js')).login(args[0], (await import('../core/project.js')).findRoot(flags.project || process.env.TASTE_PROJECT || process.cwd()));
  if (cmd === 'account') return (await import('./account.js')).account(flags);
  if (cmd === 'copies') return (await import('./account.js')).copies(flags);
  if (cmd === 'home') return (await import('./serve.js')).home(flags);

  if (cmd === 'tools') return listTools(args[0]);

  const { findRoot, loadProject } = await import('../core/project.js');
  // Outside a project, `taste open` shows your designs instead.
  if (cmd === 'open' && !findRoot(flags.project || process.env.TASTE_PROJECT || process.cwd())) return (await import('./serve.js')).openHome(flags);
  const project = loadProject(flags.project);
  if (cmd === 'serve' || cmd === 'open') return (await import('./serve.js')).serve(project, { ...flags, open: cmd === 'open' && !flags['no-open'] });

  // An agent that works from the shell shows on the canvas from its first `taste wait`.
  const [{ atWork, iAm }, { shellAgent }] = await Promise.all([import('../core/sessions.js'), import('../agents/who.js')]);
  iAm(shellAgent());
  if (atWork(project)) (await import('../ops/report.js')).reportCommand(project, cmd, args);

  switch (cmd) {
    case 'tool':
      return runTool(project, args, flags);
    case 'status':
      return (await import('../ops/review.js')).status(project);
    case 'comments':
      return (await import('../ops/review.js')).comments(project, { status: flags.status || (flags.all ? 'all' : 'open'), page: flags.page || args[0], json: flags.json });
    case 'changes':
      return (await import('../ops/review.js')).changes(project, { since: flags.since, item: args[0], json: flags.json });
    case 'brief':
      return (await import('../ops/canvas.js')).brief(project, { page: args[0], text: typeof flags.set === 'string' ? flags.set : flags.set === true ? '' : undefined });
    case 'variant':
    case 'variants':
      return (await import('../ops/variants.js')).variants(project, { item: args[0], labels: args.slice(1), count: flags.count });
    case 'keep':
      return (await import('../ops/variants.js')).keep(project, { item: args[0] });
    case 'history':
      return (await import('../ops/history.js')).history(project, { item: args[0], version: args[1], restore: !!flags.restore });
    case 'address':
      return (await import('../ops/review.js')).address(project, idsAndText(args));
    case 'wait': {
      // Ctrl-C, or the agent stopping the command, still says that this process no longer listens.
      const stop = new AbortController();
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => (stop.abort(), setTimeout(() => process.exit(130), 700)));
      return (await import('../ops/handoff.js')).wait(project, { timeout: flags.timeout, signal: stop.signal });
    }
    case 'send': {
      const { ids, text } = idsAndText(args);
      return (await import('../ops/handoff.js')).send(project, { ids: ids.length ? ids : undefined, note: flags.note || text });
    }
    case 'ask':
      return (await import('../ops/tasks.js')).ask(project, { prompt: args.join(' '), on: [].concat(flags.on === undefined || flags.on === true ? [] : String(flags.on).split(',')), agent: flags.agent, model: flags.model, code: !!flags.code, directions: flags.directions });
    case 'tasks':
      return (await import('../ops/tasks.js')).tasks(project, flags);
    case 'reply':
      return (await import('../ops/review.js')).reply(project, { id: args[0], text: args.slice(1).join(' ') });
    case 'close':
      return (await import('../ops/review.js')).setStatus(project, { ...idsAndText(args), status: 'closed' });
    case 'reopen':
      return (await import('../ops/review.js')).setStatus(project, { ...idsAndText(args), status: 'open' });
    case 'comment':
      return (await import('../ops/review.js')).comment(project, { ref: args[0], text: args.slice(1).join(' '), selector: flags.selector });
    case 'shot':
      if (!args[0]) throw new TasteError('Usage: taste shot <item|page>');
      return (await (await import('../ops/canvas.js')).shot(project, { ref: args[0], scale: flags.scale, out: flags.out, selector: flags.selector })).text;
    case 'inspect':
      if (!args[0]) throw new TasteError('Usage: taste inspect <item> [selector] [--depth 6]');
      return (await import('../ops/canvas.js')).inspect(project, { ref: args[0], selector: args.slice(1).join(' ') || flags.selector, depth: flags.depth });
    case 'export':
      if (!args[0]) throw new TasteError('Usage: taste export <item|page> [--format png|pdf]');
      return (await import('../ops/canvas.js')).exportScreens(project, { ref: args[0], format: flags.format, scale: flags.scale });
    case 'sync':
      return (await import('../ops/canvas.js')).sync(project, { page: args[0] });
    case 'fork':
      if (!args[0]) throw new TasteError('Usage: taste fork <live item> [--as name]');
      return (await import('../ops/canvas.js')).fork(project, { ref: args[0], as: flags.as });
    case 'add':
      return (await import('../ops/canvas.js')).add(project, { what: args[0], page: args[1], value: args[0] === 'page' ? args[1] : args.slice(2).join(' '), source: flags.source, width: flags.width, height: flags.height, name: flags.name, fullPage: flags['full-page'] });
    case 'tidy':
      return (await import('../ops/canvas.js')).tidy(project, { page: args[0], files: flags['by-name'] });
    case 'discover':
      return (await import('../ops/canvas.js')).discover(project, { source: flags.source, page: flags.page });
    case 'refs':
      return (await import('../ops/canvas.js')).refs(project, { page: args[0] });
    case 'selection':
      return (await import('../ops/canvas.js')).selection(project);
    case 'share':
      return (await import('../ops/share.js')).share(project, { start: flags.start, stop: flags.stop, renew: flags.new, name: flags.name });
    case 'guide':
      return (await import('../ops/canvas.js')).guide(project, { write: flags.write });
    case 'tokens': {
      const { tokens } = await import('../ops/tokens.js');
      const known = ['list', 'set', 'rename', 'rm', 'import', 'export', 'lint'];
      const action = known.includes(args[0]) ? args[0] : 'list';
      const rest = known.includes(args[0]) ? args.slice(1) : args;
      return tokens(project, { action, name: rest[0], value: rest.slice(1).join(' ') || undefined, to: rest[1], file: rest[0], scope: flags.scope, set: flags.set, type: flags.type, description: flags.description, replace: flags.replace, format: flags.format, out: flags.out, write: flags.write, group: flags.group, filter: action === 'list' ? rest[0] : undefined });
    }
    default:
      throw new TasteError(`Unknown command "${cmd}". Run \`taste help\`.`);
  }
}

async function listTools(name) {
  const { TOOLS } = await import('../mcp/tools.js');
  if (!name) return TOOLS.map((t) => `${t.name.padEnd(24)} ${t.description.split(/(?<=\.)\s/)[0]}`).join('\n');
  const t = TOOLS.find((x) => x.name === name || x.name === `taste_${name}`);
  if (!t) throw new TasteError(`No tool "${name}". Run \`taste tools\`.`);
  const props = Object.entries(t.inputSchema.properties || {}).map(([k, v]) => `  ${k}${t.inputSchema.required?.includes(k) ? '' : '?'}: ${[].concat(v.type || 'object').join('|')}${v.enum ? ` (${v.enum.filter(Boolean).join(', ')})` : ''}${v.description ? `  ${v.description}` : ''}`);
  return [t.name, t.description, '', ...(props.length ? props : ['  no arguments'])].join('\n');
}

/** Runs an MCP tool from the shell: arguments as one JSON object, or as --key value flags. */
async function runTool(project, args, flags) {
  const { TOOLS } = await import('../mcp/tools.js');
  const name = args[0];
  const t = TOOLS.find((x) => x.name === name || x.name === `taste_${name}`);
  if (!t) throw new TasteError(`No tool "${name}". Run \`taste tools\`.`);
  let input = {};
  if (args[1]) {
    try {
      input = JSON.parse(args.slice(1).join(' '));
    } catch {
      throw new TasteError(`Arguments must be one JSON object, such as '{"item": "home"}'.`);
    }
  }
  for (const [k, v] of Object.entries(flags)) {
    if (k === 'project') continue;
    const type = [].concat(t.inputSchema.properties?.[k]?.type || 'string');
    input[k] = type.includes('array') ? String(v).split(',') : type.includes('number') ? +v : type.includes('boolean') ? v !== 'false' : v;
  }
  const out = await t.run(project, input);
  if (typeof out === 'string') return out;
  return [out.text, ...(out.images || [])].join('\n');
}

export async function main(argv) {
  try {
    const out = await run(argv);
    if (typeof out === 'string' && out) console.log(out);
  } catch (e) {
    if (e instanceof TasteError) console.error(e.message);
    else console.error(e.stack || e.message);
    process.exitCode = 1;
  }
}

export { spawn };
