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

const LOCAL = /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0|[\w-]+\.local)$/;

/** What taste.json says about the app at `origin`, or null. */
const sourceAt = (project, origin) => Object.values(project.config.sources || {}).find((s) => s.url && new URL(s.url).origin === origin) || null;

/** Whether the screens of an app are kept current on their own: a site on the internet is, an app on this computer only if its source says `"auto": true`. */
export const followed = (project, origin) => sourceAt(project, origin)?.auto ?? !LOCAL.test(new URL(origin).hostname);

/** CSS that hides what a source's `hide` names (a cookie notice), or ''. */
export function hideFor(project, origin) {
  const hide = [].concat(sourceAt(project, origin)?.hide || []).join(', ');
  return hide ? `${hide} { display: none !important }` : '';
}

/**
 * Live sources: the apps live screens come from. Each origin gets a proxy the
 * canvas frames go through, and a source with a `start` command in taste.json
 * is started the first time a sync needs it.
 */
export class Sources {
  constructor(ctx) {
    this.ctx = ctx;
    this.proxies = new Map();
    this.opening = new Map();
    this.ensuring = new Map();
    this.children = new Map();
    this.checked = new Map();
    this.failed = new Set();
    this.down = new Map();
  }

  /** The port of the proxy in front of `origin`, created on first use. Synchronous once it exists. */
  proxyPort(origin) {
    const p = this.proxies.get(origin);
    return p?.port || null;
  }

  /** The ports of every proxy that runs. */
  ports() {
    return [...this.proxies.values()].map((p) => p.port);
  }

  async openProxies(origins) {
    await Promise.all(
      origins.map((origin) => {
        if (this.proxies.has(origin)) return null;
        let p = this.opening.get(origin);
        if (!p) {
          p = createProxy({ origin, agentUrl: `http://127.0.0.1:${this.ctx.port}/frame-agent.js`, onDown: () => this.start(origin), head: () => this.ctx.live.head(origin), session: () => this.ctx.live.session(origin) })
            .then((proxy) => {
              this.proxies.set(origin, proxy);
              return proxy;
            })
            .finally(() => this.opening.delete(origin));
          this.opening.set(origin, p);
        }
        return p;
      }),
    );
  }

  /** Starts the app behind `origin` when taste.json says how. Returns the source's name, or null. */
  start(origin) {
    const project = this.ctx.project;
    const [name, src] = Object.entries(project.config.sources || {}).find(([, s]) => s.url && new URL(s.url).origin === origin) || [];
    if (!src?.start) return null;
    if (this.failed.has(name)) return null;
    if (!this.children.has(name)) {
      const child = spawn(src.start, { shell: true, cwd: path.resolve(project.root, src.cwd || '..'), stdio: 'ignore', detached: false });
      const began = Date.now();
      this.children.set(name, child);
      child.on('exit', () => {
        this.children.delete(name);
        // A command that dies at once is not retried on every frame load.
        if (Date.now() - began < 5000) this.failed.add(name);
      });
    }
    return name;
  }

  /** Makes sure the app behind a live item answers, starting it when taste.json says how. */
  async ensure(item) {
    const { origin } = liveTarget(this.ctx.project, item);
    const seen = this.checked.get(origin);
    if (seen && Date.now() - seen < 15000) return;
    let inflight = this.ensuring.get(origin);
    if (!inflight) {
      inflight = (async () => {
        if (await reachable(origin)) return void this.checked.set(origin, Date.now());
        const down = new TasteError(`${origin} is not running. Start the app, or add a "start" command to this source in taste.json.`);
        // Forty screens of an app that is down fail at once, not one timeout each.
        if (Date.now() - (this.down.get(origin) || 0) < 8000) throw down;
        this.failed.clear();
        const name = this.start(origin);
        if (!name) {
          this.down.set(origin, Date.now());
          throw down;
        }
        for (let i = 0; i < 90; i++) {
          await sleep(1000);
          if (await reachable(origin)) return void this.checked.set(origin, Date.now());
          if (!this.children.has(name)) break;
        }
        throw new TasteError(`Started "${this.ctx.project.config.sources[name].start}" but ${origin} did not come up.`);
      })().finally(() => this.ensuring.delete(origin));
      this.ensuring.set(origin, inflight);
    }
    return inflight;
  }

  /** Forgets which apps answered, so the next `ensure` asks again: a sync after the app was restarted or stopped. */
  recheck() {
    this.checked.clear();
    this.down.clear();
  }

  close() {
    for (const p of this.proxies.values()) p.close?.();
    for (const c of this.children.values()) c.kill();
  }
}
