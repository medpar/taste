import { readFileSync } from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { threadOf } from '../agents/thread.js';
import { appOf, bundleOf, folder, nameOf } from '../agents/who.js';
import { REPLY_STYLE } from '../core/comments.js';
import { loadProject } from '../core/project.js';
import { iAm, leaves } from '../core/sessions.js';
import { TasteError } from '../core/util.js';
import { openRoots } from '../server/daemon.js';
import { closeServers, keepServers } from '../ops/remote.js';
import { report } from '../ops/report.js';
import { remember, settleIfChanged } from '../ops/settle.js';
import { readArgs } from './args.js';
import { READ_ONLY, TOOLS, TOOLS_BY_NAME, toContent } from './tools.js';

/**
 * A minimal MCP server over stdio: JSON-RPC 2.0, one message per line. It
 * implements what agents use (initialize, tools/list, tools/call) and nothing
 * else, so there is no SDK to install or keep up to date.
 */

const VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = `Taste is this project's design canvas. Designs are small files in the taste/ folder that you may also edit with your file tools.
- Start with taste_status, read taste_guide once per session, then taste_comments for the person's feedback.
- Read a screen with taste_tree: every element has an @line:offset you pass to the node tools (taste_styles, taste_update_styles, taste_set_text, taste_write, taste_move…). Read exact values with taste_styles or taste_code, never from a screenshot.
- Write one visual group per call, check it with taste_screenshot, and call taste_finish when you are done.
- Keep every page in order: whenever you added, removed or moved screens on a page, call taste_tidy on it before you finish, so no gaps or stray screens are left. Never leave a page scattered.
- After a change asked for in a comment, mark it with taste_comment_update (action "address"). ${REPLY_STYLE} The person closes comments, never you.
- When the person is reviewing on the canvas, call taste_wait to listen: it returns the comments they send with the Send button. Address them, then wait again.
- Porting a design to the codebase: read it with taste_code and taste_styles, change the app, then run taste_sync to check the live screens.`;

export async function serve(projectDir) {
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  // What the agent writes reaches the cloud copy even with no canvas open.
  import('../server/background.js').then((b) => b.ensureSync()).catch(() => {});
  let roots = [];
  let wantsRoots = false;
  let last = null; // the project of the last call

  /**
   * The project this server works on. An agent usually starts it inside the
   * project. Editors that start it elsewhere say which folders are open (MCP
   * roots); failing that, the one canvas that is running is the project.
   */
  const project = () => {
    const tried = [projectDir, process.env.TASTE_PROJECT, process.cwd(), ...roots].filter(Boolean);
    for (const dir of tried) {
      try {
        return loadProject(dir);
      } catch {}
    }
    const open = openRoots();
    if (open.length === 1) return loadProject(open[0]);
    throw new TasteError('No taste/ folder found. Run `taste init` in the project, or start this server with `taste mcp --project <dir>`.');
  };

  async function handle(msg) {
    const { id, method, params = {} } = msg;
    if (!method) {
      // The answer to our own roots/list request.
      if (id === 'taste-roots' && msg.result?.roots) roots = msg.result.roots.map((r) => (r.uri?.startsWith('file:') ? fileURLToPath(r.uri) : null)).filter(Boolean);
      return;
    }
    const reply = (result) => id !== undefined && send({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } });
    switch (method) {
      case 'notifications/initialized':
      case 'notifications/roots/list_changed':
        if (wantsRoots) send({ jsonrpc: '2.0', id: 'taste-roots', method: 'roots/list' });
        return;
      case 'initialize':
        wantsRoots = !!params.capabilities?.roots;
        iAm({ key: String(process.pid), pid: process.pid, agent: nameOf(params.clientInfo), app: appOf(), bundle: bundleOf(), cwd: folder(), via: 'mcp', thread: threadOf() });
        return reply({
          protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'taste', version: VERSION },
          instructions: INSTRUCTIONS,
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case 'resources/list':
        return reply({ resources: [] });
      case 'prompts/list':
        return reply({ prompts: [] });
      case 'tools/call': {
        const tool = TOOLS_BY_NAME.get(params.name);
        if (!tool) return fail(-32602, `Unknown tool: ${params.name}`);
        const stop = new AbortController();
        waits.set(id, stop);
        try {
          const on = (last = project());
          const args = readArgs(tool, params.arguments);
          try {
            report(on, tool.name, args);
            if (tool.name === 'taste_wait') settleIfChanged(on);
            else remember(on, tool.name);
          } catch {} // the canvas not knowing is no reason for the tool to fail
          const result = await tool.run(on, args, { signal: stop.signal });
          // What the person did to their pages while the agent waited is theirs.
          if (tool.name === 'taste_wait') remember(on, null, { again: true });
          return reply({ content: await toContent(result) });
        } catch (e) {
          return reply({ content: [{ type: 'text', text: e instanceof TasteError ? e.message : `Taste failed: ${e.message}` }], isError: true });
        } finally {
          waits.delete(id);
        }
      }
      default:
        if (id !== undefined) fail(-32601, `Method not found: ${method}`);
    }
  }

  // Node tools render screens one call after another: keep one headless canvas between calls.
  const waits = new Map();
  keepServers(true);
  const rl = readline.createInterface({ input: process.stdin });
  // Read-only tool calls run concurrently; mutating calls wait for prior work and serialize.
  let writeChain = Promise.resolve();
  const activeReads = new Set();
  const runRead = (msg) => {
    const p = writeChain.then(() => handle(msg)).catch((e) => process.stderr.write(`taste mcp: ${e.message}\n`));
    activeReads.add(p);
    p.finally(() => activeReads.delete(p));
  };
  const runWrite = (msg) => {
    const waitReads = activeReads.size ? Promise.allSettled([...activeReads]) : Promise.resolve();
    writeChain = writeChain
      .then(() => waitReads)
      .then(() => handle(msg))
      .catch((e) => process.stderr.write(`taste mcp: ${e.message}\n`));
  };
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    // A wait can last minutes: it runs beside the other calls, and the client can cancel it.
    if (msg.method === 'notifications/cancelled') return waits.get(msg.params?.requestId)?.abort();
    if (msg.method === 'tools/call' && msg.params?.name === 'taste_wait') return void handle(msg).catch((e) => process.stderr.write(`taste mcp: ${e.message}\n`));
    if (msg.method === 'tools/call' && READ_ONLY.has(msg.params?.name)) return void runRead(msg);
    runWrite(msg);
  });
  await new Promise((r) => rl.on('close', r));
  for (const w of waits.values()) w.abort();
  await writeChain;
  await Promise.allSettled([...activeReads]);
  if (last) {
    try {
      settleIfChanged(last, { byTool: true });
    } catch {}
    leaves(last);
  }
  await closeServers();
}
