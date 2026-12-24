import { spawn } from 'node:child_process';
import { listRecipes, removeRecipe, saveRecipe } from '../core/recipes.js';
import { listSessions } from '../core/sessions.js';
import { byScreen } from '../core/tasks.js';
import { bundleOf } from '../agents/who.js';
import { TasteError } from '../core/util.js';
import { makeVariants } from '../core/variants.js';
import { readJson } from './respond.js';

/**
 * Asking an agent for something from the canvas (runner.js), and the recipes
 * offered when you do. None of this exists in a shared copy: agents run on
 * the computer of the person who asks.
 */

const runner = (ctx) => {
  if (!ctx.runner) throw new TasteError('Agents run on your own computer. Open this design in Taste to ask one.');
  return ctx.runner;
};

export const taskRoutes = {
  'GET /api/agents': (ctx) => ({ agents: ctx.runner?.runnable() || [], recipes: listRecipes(ctx.project) }),
  // Brings the app an agent's chat is in to the front. Only what that agent said of itself is opened, never a name from the page.
  'POST /api/agents/open': async (ctx, req) => {
    const { id } = await readJson(req);
    const { bundle } = listSessions(runner(ctx).ctx.project).find((s) => s.id === id) || {};
    if (!bundle || process.platform !== 'darwin' || !bundleOf({ __CFBundleIdentifier: bundle })) throw new TasteError('Taste does not know which app that agent is in.');
    spawn('open', ['-b', bundle], { stdio: 'ignore', detached: true }).unref();
    return { ok: true };
  },
  'GET /api/tasks': (ctx, req, url) => {
    const id = url.searchParams.get('id');
    if (!id) return { tasks: ctx.runner?.list() || [] };
    const { session, ...task } = runner(ctx).find(id);
    return { task };
  },
  /** One task; one per screen with `each`; or `directions` of them (a number, or what each one tries), each on its own variant of the screen. */
  'POST /api/tasks': async (ctx, req) => {
    const b = await readJson(req);
    const run = runner(ctx);
    const group = `g${Date.now().toString(36)}`;
    const named = Array.isArray(b.directions) ? b.directions.map((s) => String(s).trim()).filter(Boolean) : [];
    const n = Math.min(4, Math.max(1, named.length || +b.directions || 1));
    if (n > 1 || named.length) {
      if (b.targets?.length !== 1) throw new TasteError('Directions are tried on one screen at a time.');
      const made = makeVariants(ctx.project, b.targets[0].id, { labels: Array.from({ length: n }, (_, i) => named[i] || `Direction ${i + 1}`) });
      return { tasks: made.map((v, i) => run.add({ ...b, targets: [{ ...b.targets[0], id: v.id }], group, direction: { n: i + 1, of: n, ...(named[i] ? { label: named[i] } : {}) } })) };
    }
    if (b.each) {
      const parts = b.comments?.length ? byScreen(ctx.project, b.comments) : (b.targets || []).map((t) => ({ targets: [t] }));
      if (parts.length > 1) return { tasks: parts.map((p) => run.add({ ...b, ...p, group })) };
    }
    return { tasks: [run.add(b)] };
  },
  'POST /api/tasks/reply': async (ctx, req) => {
    const b = await readJson(req);
    return { task: runner(ctx).reply(b.id, b) };
  },
  'POST /api/tasks/stop': async (ctx, req) => ({ task: runner(ctx).stop((await readJson(req)).id) }),
  'POST /api/tasks/undo': async (ctx, req) => {
    const b = await readJson(req);
    return { task: runner(ctx).undo(b.id, !!b.redo) };
  },
  'DELETE /api/tasks': async (ctx, req) => ({ removed: runner(ctx).remove((await readJson(req)).ids) }),
  'POST /api/recipes': async (ctx, req) => ({ recipe: saveRecipe(ctx.project, await readJson(req)), recipes: listRecipes(ctx.project) }),
  'DELETE /api/recipes': async (ctx, req) => (removeRecipe(ctx.project, (await readJson(req)).id), { recipes: listRecipes(ctx.project) }),
};
