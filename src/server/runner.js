import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { launchOf, runnable } from '../agents/run.js';
import { stepOf } from '../agents/steps.js';
import { scan } from '../core/project.js';
import { keepChanges, listTasks, newTask, removeTask, saveTask, snapshot, sweepTasks, taskPrompt, undoTask } from '../core/tasks.js';
import { TasteError, now } from '../core/util.js';
import { workingList } from './api-nodes.js';

/**
 * Runs the tasks handed to an agent from the canvas. Up to three at a time;
 * two never work on the same screen at once, the later one waits. Each agent
 * is a child process of this server, so closing the canvas stops it.
 */

const MAX = 3;
const LONGEST = 30 * 60 * 1000;
const STEPS = 200;

/** A task as the canvas gets it: everything but its long list of steps, which it asks for when it shows them. */
const brief = (t) => ({ ...t, steps: t.steps.length, last: t.steps.at(-1) || null, screen: t.steps.findLast((s) => s.screen)?.screen || null, session: undefined });

export class Runner {
  constructor(ctx) {
    this.ctx = ctx;
    this.live = new Map(); // id -> {child, before, touched, timer, stopped}
    this.tasks = listTasks(ctx.project).map((t) => (t.status === 'running' || t.status === 'queued' ? { ...t, status: 'stopped', ended: t.ended || now(), error: 'The canvas closed before it finished.' } : t));
    this.agents = null;
    this.agentsAt = 0;
    this.due = new Map();
    this.touched = new Map(); // id -> the screens it wrote, for the tasks that ran beside it
  }

  /** The agents on this computer; looked up again now and then, since one may be installed meanwhile. */
  runnable() {
    if (!this.agents || Date.now() - this.agentsAt > 60000) [this.agents, this.agentsAt] = [runnable(), Date.now()];
    return this.agents;
  }

  list() {
    return this.tasks.map(brief);
  }

  get busy() {
    return this.live.size > 0;
  }

  find(id) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) throw new TasteError(`No task "${id}".`);
    return t;
  }

  /** Tells the canvas, at most a few times a second per task. */
  tell(t, soon = false) {
    if (soon) {
      if (!this.due.has(t.id)) this.due.set(t.id, setTimeout(() => this.tell(t), 160));
      return;
    }
    clearTimeout(this.due.get(t.id));
    this.due.delete(t.id);
    this.ctx.emit({ type: 'task', task: brief(t) });
  }

  add(b) {
    const agents = this.runnable();
    if (!agents.length) throw new TasteError('No agent to start. Install Claude Code or Codex on this computer, then try again.');
    const agent = b.agent || agents[0].id;
    if (!agents.some((a) => a.id === agent)) throw new TasteError(`"${agent}" is not installed on this computer.`);
    const t = newTask(this.ctx.project, this.tasks, { ...b, agent });
    if (b.direction) t.direction = b.direction;
    this.tasks.push(t);
    this.tasks = sweepTasks(this.ctx.project, this.tasks);
    saveTask(this.ctx.project, t);
    this.tell(t);
    this.next();
    return brief(t);
  }

  /** Asks for more in the same conversation with the agent. */
  reply(id, b) {
    const t = this.find(id);
    if (!t.ended) throw new TasteError('It is still working. Stop it, or wait for it to finish.');
    const again = this.add({ ...b, agent: t.agent, model: t.model, scope: t.scope, page: t.page, targets: b.targets?.length ? b.targets : t.targets, parent: t.id });
    if (t.session) this.find(again.id).session = t.session;
    return again;
  }

  next() {
    const running = this.tasks.filter((t) => t.status === 'running');
    const taken = new Set(running.flatMap((t) => t.targets.map((x) => x.id)));
    let free = MAX - running.length;
    for (const t of this.tasks) {
      if (t.status !== 'queued') continue;
      const clash = t.targets.some((x) => taken.has(x.id));
      for (const x of t.targets) taken.add(x.id);
      if (clash || free <= 0) continue;
      free--;
      this.start(t);
    }
  }

  start(t) {
    const { project } = this.ctx;
    const run = { before: snapshot(project), touched: new Set(t.targets.map((x) => x.id)), overlap: new Set(), at: 0, items: [] };
    for (const [id, other] of this.live) (other.overlap.add(t.id), run.overlap.add(id));
    let launch;
    try {
      launch = launchOf(project, t);
      run.child = spawn(launch.cmd, launch.args, { cwd: launch.cwd, env: launch.env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    } catch (e) {
      return this.end(t, { error: e.message });
    }
    this.live.set(t.id, run);
    this.touched.set(t.id, run.touched);
    t.status = 'running';
    t.started = now();
    saveTask(project, t);
    this.mark(t, true);
    this.tell(t);
    run.timer = setTimeout(() => this.halt(t, 'It worked for 30 minutes, so Taste stopped it.'), LONGEST);
    run.timer.unref?.();

    const out = {};
    let errText = '';
    const take = (line) => {
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        return;
      }
      const r = launch.read(e);
      if (!r) return;
      if (r.session) t.session = r.session;
      if (r.reply) out.reply = r.reply;
      if (r.error) out[r.soft ? 'soft' : 'error'] = String(r.error);
      // A lost connection is worth seeing while the agent tries again.
      for (const s of r.steps || (r.soft ? [{ say: String(r.error) }] : [])) this.step(t, run, s);
    };
    const utf8 = new StringDecoder('utf8');
    let rest = '';
    run.child.stdout.on('data', (d) => {
      const lines = (rest + utf8.write(d)).split('\n');
      rest = lines.pop();
      lines.forEach(take);
    });
    run.child.stderr.on('data', (d) => (errText = (errText + d).slice(-2000)));
    run.child.stdin.on('error', () => {});
    run.child.on('error', (e) => this.end(t, { error: `${launch.name} did not start: ${e.message}` }));
    run.child.on('close', (code) => {
      if (rest.trim()) take(rest);
      const failed = out.error || (code && !out.reply ? out.soft || errText.trim().split('\n').pop() || `${launch.name} stopped with code ${code}.` : null);
      this.end(t, failed ? { error: failed, reply: out.reply } : { reply: out.reply });
    });
    run.child.stdin.end(taskPrompt(project, t));
  }

  step(t, run, raw) {
    // The list of screens changes while an agent adds some; read it again at most every second.
    if (Date.now() - run.at > 1000) [run.items, run.at] = [scan(this.ctx.project).flatMap((p) => p.items), Date.now()];
    const s = stepOf(run.items, raw);
    if (!s) return;
    const writes = raw.tool && !/^(?:Read|Grep|Glob|Bash)$|taste_(?:tree|children|node_info|find|code|styles|fonts|image|screenshot|status|guide|comments|history|changes)$/.test(raw.tool);
    if (writes && s.screen) run.touched.add(s.screen);
    const last = t.steps.at(-1);
    if (last && last.text === s.text) last.n = (last.n || 1) + 1;
    else t.steps.push({ at: Date.now(), ...s });
    if (t.steps.length > STEPS) t.steps.splice(1, t.steps.length - STEPS);
    if (s.screen && this.ctx.working?.has(s.screen)) this.ctx.working.set(s.screen, Date.now());
    this.tell(t, true);
  }

  /** Shows, or stops showing, that an agent works on the task's screens. */
  mark(t, on) {
    const { ctx } = this;
    ctx.working ||= new Map();
    const others = new Set([...this.live.keys()].filter((id) => id !== t.id).flatMap((id) => this.find(id).targets.map((x) => x.id)));
    for (const x of t.targets) {
      if (on) ctx.working.set(x.id, Date.now());
      else if (!others.has(x.id)) ctx.working.delete(x.id);
    }
    ctx.emit({ type: 'working', ids: workingList(ctx) });
  }

  end(t, { reply, error, stopped = false }) {
    if (t.ended) return;
    const run = this.live.get(t.id);
    this.live.delete(t.id);
    clearTimeout(run?.timer);
    stopped ||= !!run?.stopped;
    const why = stopped ? run?.why : error;
    t.ended = now();
    t.status = stopped ? 'stopped' : error ? 'failed' : 'done';
    if (reply) t.reply = reply.trim().slice(0, 6000);
    if (why) t.error = why.slice(0, 600);
    if (run) {
      try {
        // A file another task was working on at the same time is that task's change, unless this one wrote it too.
        const theirs = new Set([...run.overlap].flatMap((id) => [...(this.touched.get(id) || [])]));
        const mine = (rel) => {
          const screen = rel.startsWith('pages/') ? rel.slice(6) : null;
          return !screen || run.touched.has(screen) || !theirs.has(screen);
        };
        const changed = keepChanges(this.ctx.project, t, run.before, mine);
        if (changed.length) t.changed = changed;
      } catch (e) {
        if (!this.ctx.opts?.quiet) console.error(e);
      }
      this.mark(t, false);
      if (!this.live.size) this.touched.clear();
    }
    saveTask(this.ctx.project, t);
    this.tell(t);
    if (!this.closing) this.next();
  }

  halt(t, why = '') {
    const run = this.live.get(t.id);
    if (!run) return;
    run.stopped = true;
    run.why = why;
    const kill = (sig) => {
      try {
        // The whole group: the agent, its tools and the commands it started.
        if (process.platform === 'win32') run.child.kill(sig);
        else process.kill(-run.child.pid, sig);
      } catch {}
    };
    kill('SIGTERM');
    setTimeout(() => this.live.has(t.id) && (kill('SIGKILL'), this.end(t, {})), 3000).unref?.();
  }

  stop(id) {
    const t = this.find(id);
    if (t.status === 'queued') this.end(t, { stopped: true });
    else this.halt(t);
    return brief(t);
  }

  undo(id, redo) {
    const t = this.find(id);
    if (!t.ended) throw new TasteError('It is still working. Stop it first.');
    undoTask(this.ctx.project, t, { redo });
    t.undone = !redo;
    saveTask(this.ctx.project, t);
    this.tell(t);
    return brief(t);
  }

  remove(ids) {
    const gone = this.tasks.filter((t) => t.ended && (!ids || ids.includes(t.id)));
    for (const t of gone) removeTask(this.ctx.project, t.id);
    this.tasks = this.tasks.filter((t) => !gone.includes(t));
    this.ctx.emit({ type: 'task', removed: gone.map((t) => t.id) });
    return gone.length;
  }

  /** The canvas closes: every agent it started stops with it. */
  close() {
    this.closing = true;
    for (const id of [...this.live.keys()]) {
      const t = this.find(id);
      this.halt(t, 'The canvas closed before it finished.');
      this.end(t, {});
    }
    for (const t of this.tasks) if (t.status === 'queued') this.end(t, { stopped: true });
    for (const t of this.due.values()) clearTimeout(t);
  }
}
