import path from 'node:path';
import { spawn } from 'node:child_process';
import { liveTarget } from '../core/project.js';
import { TasteError, sleep } from '../core/util.js';
import { createProxy } from './proxy.js';

const reachable = async (origin) => {
  try {
    await fetch(origin, { method: 'HEAD', signal: AbortSignal.timeout(1500), redirect: 'manual' });
    return true;
  } catch {
    return false;
  }
};

/**
 * Live sources: the apps live screens come from. Each origin gets a proxy the
 * canvas frames go through, and a source with a `start` command in taste.json
 * is started the first time a sync needs it.
 */
export class Sources {
  constructor(ctx) {
    this.ctx = ctx;
    this.proxies = new Map();
    this.children = new Map();
    this.checked = new Map();
  }

  /** The port of the proxy in front of `origin`, created on first use. Synchronous once it exists. */
  proxyPort(origin) {
    const p = this.proxies.get(origin);
    return p?.port || null;
  }

  async openProxies(origins) {
    await Promise.all(
      origins
        .filter((o) => !this.proxies.has(o))
        .map(async (origin) => {
          const entry = {};
          this.proxies.set(origin, entry);
          Object.assign(entry, await createProxy({ origin, agentUrl: `http://127.0.0.1:${this.ctx.port}/frame-agent.js` }));
        }),
    );
  }

  /** Makes sure the app behind a live item answers, starting it when taste.json says how. */
  async ensure(item) {
    const project = this.ctx.project;
    const { origin } = liveTarget(project, item);
    const seen = this.checked.get(origin);
    if (seen && Date.now() - seen < 15000) return;
    if (await reachable(origin)) return void this.checked.set(origin, Date.now());
    const [name, src] = Object.entries(project.config.sources || {}).find(([, s]) => s.url && new URL(s.url).origin === origin) || [];
    if (!src?.start) throw new TasteError(`${origin} is not running. Start the app, or add a "start" command to this source in taste.json.`);
    if (!this.children.has(name)) {
      const child = spawn(src.start, { shell: true, cwd: path.resolve(project.root, src.cwd || '..'), stdio: 'ignore', detached: false });
      this.children.set(name, child);
      child.on('exit', () => this.children.delete(name));
    }
    for (let i = 0; i < 90; i++) {
      await sleep(1000);
      if (await reachable(origin)) return void this.checked.set(origin, Date.now());
      if (!this.children.has(name)) break;
    }
    throw new TasteError(`Started "${src.start}" but ${origin} did not come up.`);
  }

  close() {
    for (const p of this.proxies.values()) p.close?.();
    for (const c of this.children.values()) c.kill();
  }
}
