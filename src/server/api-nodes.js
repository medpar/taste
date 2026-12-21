import { stylesBatchExpression } from '../core/inspect.js';
import { childrenExpression, findExpression, fontsExpression, imageExpression, nodesExpression, toSelector } from '../core/query.js';
import { elementSource, toJsx } from '../core/code.js';
import { readLayout } from '../core/layout.js';
import { isFrame, resolveItem } from '../core/project.js';
import { TasteError } from '../core/util.js';
import { readJson } from './respond.js';
import { pagesOf } from './state.js';

/**
 * Endpoints for the node tools: questions asked of a headless render of a
 * screen, and the "agent is working here" marks the canvas shows while an
 * agent edits a screen.
 */

const screen = (ctx, id) => {
  const found = resolveItem(ctx.project, id);
  if (!isFrame(found.kind)) throw new TasteError(`${id} is not a screen.`);
  const box = readLayout(ctx.project, found.page)[found.file];
  if (box && Number.isFinite(box.w)) return { ...found, ...box };
  for (const p of pagesOf(ctx.project)) {
    if (p.slug !== found.page) continue;
    const hit = p.items.find((i) => i.id === found.id);
    if (hit) return hit;
  }
  return found;
};

const EXPRESSIONS = {
  nodes: (b) => nodesExpression(b.refs || [], { all: !!b.all }),
  children: (b) => childrenExpression(b.refs || ['body']),
  find: (b) => findExpression(b.args || {}),
  fonts: (b) => fontsExpression(b.args?.families || []),
  image: (b) => imageExpression(b.refs?.[0]),
  // Computed styles of several elements in one render, resolving :root tokens once.
  styles: (b) => stylesBatchExpression((b.refs || []).map((r) => toSelector(r))),
};

/** Agents mark the screens they edit; a mark left behind clears itself after a few minutes. */
const STALE = 3 * 60 * 1000;

export function workingList(ctx) {
  const now = Date.now();
  for (const [id, at] of ctx.working || []) if (now - at > STALE) ctx.working.delete(id);
  return [...(ctx.working || new Map()).keys()];
}

export const nodeRoutes = {
  'POST /api/query': async (ctx, req) => {
    const b = await readJson(req);
    const make = EXPRESSIONS[b.kind];
    if (!make) throw new TasteError(`Unknown query "${b.kind}".`);
    const it = screen(ctx, b.id);
    if (it.kind === 'live') await ctx.sources.ensure(it);
    return { id: it.id, kind: it.kind, result: await ctx.shooter.evaluate(it, make(b)) };
  },
  // The markup of picked elements as the file has it, or as JSX for a React codebase.
  'POST /api/code': async (ctx, req) => {
    const b = await readJson(req);
    const it = screen(ctx, b.id);
    const parts = (b.nodes || []).map((n) => elementSource(ctx.project, it.id, n));
    return { code: parts.map((p) => (b.format === 'jsx' && !p.jsx ? toJsx(p.code) : p.code)).join('\n') };
  },
  'POST /api/working': async (ctx, req) => {
    const b = await readJson(req);
    ctx.working ||= new Map();
    const ids = b.ids?.length ? b.ids : b.on ? [] : [...ctx.working.keys()];
    for (const id of ids) {
      if (b.on) ctx.working.set(id, Date.now());
      else ctx.working.delete(id);
    }
    ctx.emit({ type: 'working', ids: workingList(ctx) });
    return { working: workingList(ctx) };
  },
  // Brings an item into view on the open canvas.
  'POST /api/focus': async (ctx, req) => {
    const b = await readJson(req);
    const it = b.id ? screen(ctx, b.id) : null;
    ctx.emit({ type: 'focus', id: it?.id || null, page: b.page || it?.page || null, node: (it && typeof b.node === 'string' && b.node) || null });
    return { ok: true };
  },
};
