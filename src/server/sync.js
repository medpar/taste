import fs from 'node:fs';
import path from 'node:path';
import { copiesOn, readAccount, refreshAccount } from '../core/account.js';
import { agentState } from '../core/handoff.js';
import { knownRepos } from '../core/home.js';
import { CONFIG, DIR, HOME, loadProject } from '../core/project.js';
import { removeRoom } from '../core/relay.js';
import { readShare, readSharesAll, writeShare } from '../core/share.js';
import { mkdirp, writeJSON } from '../core/util.js';
import { lockFile, stateFile } from './background.js';
import { syncingRoots } from './daemon.js';
import { Host } from './share.js';

/**
 * The background sync: one process that keeps the cloud copy of every project
 * Taste knows, while no canvas has it open (a canvas keeps its own). It
 * watches each project's taste folder and sends what changes as it is
 * written, by you or an agent; changes made in the cloud come back the same
 * way. It hands a project over when a canvas opens it, takes it back when the
 * canvas closes, and ends when you sign out or turn cloud copies off.
 */

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};

/** Takes the lock, or says another one runs. */
function lock() {
  mkdirp(HOME);
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(lockFile(), String(process.pid), { flag: 'wx' });
      return true;
    } catch {
      const pid = Number(fs.readFileSync(lockFile(), 'utf8').trim() || 0);
      try {
        if (pid && pid !== process.pid) {
          process.kill(pid, 0);
          return false;
        }
      } catch {}
      fs.rmSync(lockFile(), { force: true });
    }
  }
  return false;
}

/** One project: its Host, the watcher on its taste folder, and a frame server for JSX snapshots when one is needed. */
function follow(repo, onStatus, delay = 0) {
  const ctx = { emit: () => {}, working: null, onStatus };
  ctx.project = loadProject(path.join(repo, DIR));
  const shots = () => path.join(ctx.project.root, '.cache', 'shots');
  ctx.shooter = { file: (id) => path.join(shots(), `${id}.webp`) };
  let frameIdle = null;
  ctx.frameBase = async () => {
    clearTimeout(frameIdle);
    // A server of this process, with no watcher and no Chrome: only to bundle JSX screens.
    ctx.frames ??= import('./index.js').then(({ startServer }) => startServer({ project: ctx.project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true }));
    const srv = await ctx.frames;
    frameIdle = setTimeout(() => {
      const p = ctx.frames;
      ctx.frames = null;
      p?.then((s) => s.close()).catch(() => {});
    }, 60000);
    frameIdle.unref?.();
    return srv.url;
  };
  const host = new Host(ctx);
  const root = ctx.project.root;
  let agent = '';
  // Each write is handed over at once: the Host gathers a burst into one message.
  const changed = (abs) => {
    const rel = path.relative(root, abs).split(path.sep);
    if (rel.join('/') === CONFIG) {
      try {
        ctx.project = loadProject(root);
      } catch {}
    }
    if (rel[0] === 'pages' && rel.length === 3 && /\.(jsx|tsx)$/.test(rel[2])) host.snaps.add(`${rel[1]}/${rel[2]}`);
    if (abs.endsWith('.css')) host.assetsDirty = true;
    host.changed([abs]);
  };
  const watcher = fs.watch(root, { recursive: true }, (_e, name) => {
    if (!name || name.endsWith('.DS_Store') || name.includes('.tmp-')) return;
    const abs = path.join(root, name);
    if (name.startsWith('.cache')) {
      if (name.startsWith(path.join('.cache', 'shots')) && name.endsWith('.webp')) {
        host.extra.add(abs);
        host.soon();
      } else if (name.startsWith(path.join('.cache', 'agent'))) {
        const now = JSON.stringify(agentState(ctx.project));
        if (now !== agent) host.send({ type: 'agent', agent: JSON.parse((agent = now)) });
      }
      return;
    }
    changed(abs);
  });
  let startTimer = null;
  if (delay > 0) {
    startTimer = setTimeout(() => host.start(), delay);
    startTimer.unref?.();
  } else host.start();
  return {
    host,
    async stop() {
      clearTimeout(startTimer);
      clearTimeout(frameIdle);
      watcher.close();
      host.stop();
      if (ctx.frames) (await ctx.frames.catch(() => null))?.close();
    },
  };
}

/** Removes the private cloud copies: when cloud copies are turned off, or the project left Taste's list. */
export async function dropCopies(repos = null) {
  for (const [repo, share] of Object.entries(readSharesAll())) {
    if (!share?.private || (repos && !repos.includes(repo))) continue;
    await removeRoom(share).catch(() => {});
    writeShare(repo, null);
  }
}

export async function runSync({ quiet = false } = {}) {
  const log = (...a) => quiet || console.log(...a);
  if (!lock()) return log('The background sync is already running.');
  const a = readAccount();
  // Accounts signed in before Taste knew whether they own their relay.
  if (a && a.owner === undefined) await refreshAccount().catch(() => {});
  const follows = new Map();
  let ending = false;

  let writing = null;
  const report = () => {
    writing ??= setTimeout(() => {
      writing = null;
      const projects = {};
      for (const [repo, f] of follows) projects[repo] = { name: f.host.ctx.project.name, status: f.host.status, error: f.host.error, syncedAt: f.host.syncedAt || null };
      writeJSON(stateFile(), { pid: process.pid, projects });
    }, 300);
  };

  const end = async () => {
    if (ending) return;
    ending = true;
    for (const f of follows.values()) await f.stop();
    follows.clear();
    fs.rmSync(stateFile(), { force: true });
    try {
      if (fs.readFileSync(lockFile(), 'utf8').trim() === String(process.pid)) fs.rmSync(lockFile(), { force: true });
    } catch {}
    log('Background sync stopped.');
    process.exit(0);
  };

  const reconcile = async () => {
    if (ending) return;
    if (!copiesOn()) return end();
    const known = knownRepos();
    const open = new Set(syncingRoots().map(real));
    const want = new Set(known.filter((repo) => !open.has(real(path.join(repo, DIR))) && fs.existsSync(path.join(repo, DIR, CONFIG))));
    for (const [repo, f] of follows) {
      if (want.has(repo)) continue;
      await f.stop();
      follows.delete(repo);
      log(open.has(real(path.join(repo, DIR))) ? `Handed ${repo} to its canvas.` : `Stopped ${repo}.`);
    }
    let started = 0;
    for (const repo of want) {
      if (follows.has(repo)) continue;
      try {
        // Stagger simultaneous initial handshakes when syncing many projects at once.
        follows.set(repo, follow(repo, report, started < 3 ? 0 : (started - 2) * 150));
        started++;
        log(`Syncing ${repo}${readShare(repo) ? '' : ' (new cloud copy)'}.`);
      } catch (e) {
        log(`Cannot sync ${repo}: ${e.message}`);
      }
    }
    // A project taken off Taste's list takes its private copy with it.
    const listed = new Set(known.map(real));
    const gone = Object.keys(readSharesAll()).filter((repo) => !listed.has(real(repo)));
    if (gone.length) await dropCopies(gone);
    report();
  };

  let soon = null;
  const again = () => {
    clearTimeout(soon);
    soon = setTimeout(() => reconcile().catch((e) => log(e.message)), 200);
  };
  // Signing out, turning copies off, a project added or a canvas opened or closed: all are files here.
  const home = fs.watch(HOME, (_e, name) => ['account.json', 'projects.json', 'servers.json'].includes(name) && again());
  // A canvas that crashed never says it closed.
  const tick = setInterval(again, 60000);
  process.on('SIGTERM', end);
  process.on('SIGINT', end);
  process.on('exit', () => {
    home.close();
    clearInterval(tick);
  });
  await reconcile();
}
