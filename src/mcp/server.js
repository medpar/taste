import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { HOME, loadProject } from '../core/project.js';
import { TasteError, readJSON } from '../core/util.js';
import { TOOLS, toContent } from './tools.js';

/**
 * A minimal MCP server over stdio: JSON-RPC 2.0, one message per line. It
 * implements what agents use (initialize, tools/list, tools/call) and nothing
 * else, so there is no SDK to install or keep up to date.
 */

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = `Taste is this project's design canvas. Designs are small files in the taste/ folder: edit them directly with your file tools, and use these tools only for comments, screenshots, live-screen sync and tokens. Start with taste_status, read taste_guide once, then taste_comments. After a change, check it with taste_screenshot and mark the comment with taste_comment_update (action "address"). The person closes comments, never you.`;

export async function serve(projectDir) {
  const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
  let roots = [];
  let wantsRoots = false;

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
    const open = Object.keys(readJSON(path.join(HOME, 'servers.json'), {}) || {});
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
        return reply({
          protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'taste', version: '0.1.0' },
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
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) return fail(-32602, `Unknown tool: ${params.name}`);
        try {
          return reply({ content: toContent(await tool.run(project(), params.arguments || {})) });
        } catch (e) {
          return reply({ content: [{ type: 'text', text: e instanceof TasteError ? e.message : `Taste failed: ${e.message}` }], isError: true });
        }
      }
      default:
        if (id !== undefined) fail(-32601, `Method not found: ${method}`);
    }
  }

  const rl = readline.createInterface({ input: process.stdin });
  let pending = Promise.resolve();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    pending = pending.then(() => handle(msg)).catch((e) => process.stderr.write(`taste mcp: ${e.message}\n`));
  });
  await new Promise((r) => rl.on('close', r));
  await pending;
}
