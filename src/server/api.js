import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createComment, deleteComment, editReply, replyComment, updateComment } from '../core/comments.js';
import { saveAttachment } from '../core/attachments.js';
import { sendToAgent } from '../core/handoff.js';
import { listVersions, restoreVersion } from '../core/versions.js';
import { keepVariant, makeVariants } from '../core/variants.js';
import { forkLive } from '../core/fork.js';
import { stylesExpression, treeExpression } from '../core/inspect.js';
import { agentPrompt } from '../core/guide.js';
import { addDraft, addImage, addLive, addNote, addPage, copyItem, duplicateItem, removeItems, renameItem, restoreItems, writeNote } from '../core/items.js';
import { lockPage, orderPages, removePage, renamePage, restorePage } from '../core/pages.js';
import { duplicateElement, duplicateElements, insertElement, moveElements, removeElement, removeElements, replaceElement, swapElements, unwrapElement, wrapElements } from '../core/elements.js';
import { editElement, editElements, restoreFile } from '../core/source.js';
import { patchLayout, readLayout, tidy } from '../core/layout.js';
import { CONFIG, DIR, HOME, isFrame, itemPath, kindOf, liveTarget, resolveItem } from '../core/project.js';
import { FORMATS, exportTokens } from '../core/tokens/export.js';
import { lintTokens } from '../core/tokens/lint.js';
import { allTokens, importTokens, listSets, removeToken, setToken, tokensVersion } from '../core/tokens/store.js';
import { renameToken, tokenUses } from '../core/tokens/rename.js';
import { TasteError, exists, readJSON, writeFile } from '../core/util.js';
import { nodeRoutes } from './api-nodes.js';
import { shareRoutes } from './share-routes.js';
import { captureRoutes } from './api-capture.js';
import { taskRoutes } from './api-tasks.js';
import { readBody, readJson, sendJson, text } from './respond.js';
import { buildState, pagesOf } from './state.js';

const EXPORT_FILE = { css: 'tokens/export/tokens.css', tailwind: 'tokens/export/theme.css', dtcg: 'tokens/export/tokens.dtcg.json', json: 'tokens/export/tokens.json', 'design-md': 'DESIGN.md' };

/** Every proxy a state needs has to exist before the state is built, because frame URLs carry its port. */
async function state(ctx) {
  const pages = pagesOf(ctx.project);
  const origins = new Set();
  for (const p of pages) {
    for (const it of p.items) {
      if (it.kind !== 'live') continue;
      try {
        origins.add(liveTarget(ctx.project, it).origin);
      } catch {}
    }
  }
  if (origins.size) await ctx.sources.openProxies([...origins]);
  return buildState(ctx, pages);
}

/** "2x", "512w", "512h", "720p" or a plain number. */
function exportScale(v) {
  if (v == null || v === '') return { scale: 2, label: '2x' };
  if (typeof v === 'number') return { scale: v, label: `${v}x` };
  const m = /^(\d+(?:\.\d+)?)(x|w|h|p)$/.exec(String(v).trim());
  if (!m) throw new TasteError(`"${v}" is not a scale. Use 2x, 512w, 512h or 720p.`);
  const n = +m[1];
  if (m[2] === 'x') return { scale: Math.min(n, 4), label: `${n}x` };
  return { fit: { n, unit: m[2] }, label: `${n}${m[2]}` };
}

const item = (ctx, id) => {
  const found = resolveItem(ctx.project, id);
  const box = readLayout(ctx.project, found.page)[found.file];
  if (box && Number.isFinite(box.w)) return { ...found, ...box };
  for (const p of pagesOf(ctx.project)) {
    if (p.slug !== found.page) continue;
    const hit = p.items.find((i) => i.id === found.id);
    if (hit) return hit;
  }
  return found;
};

export const routes = {
  ...nodeRoutes,
  ...shareRoutes,
  ...taskRoutes,
  ...captureRoutes,
  'GET /api/ping': (ctx) => ({ ok: true, root: ctx.project.root, name: ctx.project.name }),
  'GET /api/state': (ctx) => state(ctx),
  'GET /api/prompt': (ctx) => ({ text: agentPrompt(ctx.project) }),

  'PUT /api/layout': async (ctx, req) => {
    const { page, patch } = await readJson(req);
    patchLayout(ctx.project, page, patch);
    // A new width changes how a screen lays out, so its thumbnail is stale.
    for (const [file, box] of Object.entries(patch)) if (box && Number.isFinite(box.w) && isFrame(kindOf(file))) ctx.shooter.request(`${page}/${file}`);
    return { ok: true };
  },

  'POST /api/tidy': async (ctx, req) => {
    const { page } = await readJson(req);
    const found = pagesOf(ctx.project).find((p) => p.slug === page);
    if (!found) throw new TasteError(`No page "${page}".`);
    return { moved: tidy(ctx.project, found, { files: true }) };
  },

  'POST /api/comments': async (ctx, req) => createComment(ctx.project, await readJson(req)),
  'PATCH /api/comments': async (ctx, req) => {
    const { ids = [], status, reply, body, by = 'you', files, refs, edit } = await readJson(req);
    return ids.map((id) => {
      // A message rewritten by whoever wrote it: the comment itself, or a reply by when it was written.
      if (edit) return editReply(ctx.project, id, edit.at, { text: edit.text, refs: edit.refs });
      if (reply || files?.length) {
        // A follow-up from a person means it is not done: a comment waiting for review or closed opens again.
        const st = status || (by === 'agent' ? undefined : 'open');
        return replyComment(ctx.project, id, { by, text: reply || '', status: st, files, refs });
      }
      return updateComment(ctx.project, id, { status, body, refs });
    });
  },
  // A file pasted or dropped on a comment: stored first, then named by the comment that carries it.
  'POST /api/comments/files': async (ctx, req, url) => saveAttachment(ctx.project, { name: url.searchParams.get('name') || '', type: req.headers['content-type'], data: await readBody(req) }),
  // Other designs on this computer, for @mentions in a comment.
  'GET /api/canvases': (ctx) => ({
    canvases: Object.keys(readJSON(path.join(HOME, 'projects.json'), {}) || {})
      .filter((repo) => repo !== ctx.project.repo && exists(path.join(repo, DIR, CONFIG)))
      .map((repo) => ({ id: repo, name: readJSON(path.join(repo, DIR, CONFIG), {})?.name || path.basename(repo) })),
  }),
  'POST /api/variants': async (ctx, req) => {
    const b = await readJson(req);
    return { made: makeVariants(ctx.project, resolveItem(ctx.project, b.item || '').id, { labels: b.labels || [], count: b.count }) };
  },
  'POST /api/variants/keep': async (ctx, req) => keepVariant(ctx.project, resolveItem(ctx.project, (await readJson(req)).item || '').id),
  'GET /api/versions': (ctx, req, url) => ({ versions: listVersions(ctx.project, resolveItem(ctx.project, url.searchParams.get('item') || '').id) }),
  'POST /api/versions/restore': async (ctx, req) => {
    const { item, v } = await readJson(req);
    return restoreVersion(ctx.project, resolveItem(ctx.project, item).id, v);
  },
  'POST /api/handoff': async (ctx, req) => {
    const r = sendToAgent(ctx.project, await readJson(req));
    if (!r) throw new TasteError('No open comments to send.');
    ctx.checkAgent?.();
    return r;
  },
  'DELETE /api/comments': async (ctx, req) => {
    for (const id of (await readJson(req)).ids || []) deleteComment(ctx.project, id);
    return { ok: true };
  },

  'POST /api/pages': async (ctx, req) => ({ page: addPage(ctx.project, (await readJson(req)).title) }),
  'PATCH /api/pages': async (ctx, req) => {
    const { page, title, locked } = await readJson(req);
    if (locked != null) lockPage(ctx.project, page, locked);
    if (title != null) renamePage(ctx.project, page, title);
    return { ok: true };
  },
  'PUT /api/pages': async (ctx, req) => {
    orderPages(ctx.project, (await readJson(req)).order || []);
    return { ok: true };
  },
  'DELETE /api/pages': async (ctx, req) => removePage(ctx.project, (await readJson(req)).page),

  'POST /api/items': async (ctx, req) => {
    const b = await readJson(req);
    if (b.kind === 'note') return { id: addNote(ctx.project, b) };
    if (b.kind === 'live') return { id: addLive(ctx.project, b) };
    if (b.kind === 'draft') return { id: addDraft(ctx.project, b) };
    // Copies of items, into this page or another: [{id, box}].
    if (b.kind === 'copy') return { ids: (b.items || []).map((c) => copyItem(ctx.project, c.id, { page: b.page, box: c.box })) };
    throw new TasteError('Notes, drafts, live screens and copies are created here. Other items are files in taste/pages.');
  },
  'PATCH /api/items': async (ctx, req) => {
    const b = await readJson(req);
    if (b.duplicate) return { id: duplicateItem(ctx.project, b.id) };
    return { id: renameItem(ctx.project, b.id, b.title) };
  },
  'DELETE /api/items': async (ctx, req) => removeItems(ctx.project, (await readJson(req)).ids || []),
  // Brings back what DELETE /api/items or DELETE /api/pages put in the trash.
  'POST /api/restore': async (ctx, req) => {
    const b = await readJson(req);
    return b.page ? { page: restorePage(ctx.project, b) } : { ids: restoreItems(ctx.project, b) };
  },
  // An edit made on the canvas: text, inline styles or classes of one element of a draft, or of several at once (batch),
  // or a change to the tree: remove, duplicate, insert, swap, move, wrap (group) and unwrap (ungroup).
  'POST /api/edit': async (ctx, req) => {
    const b = await readJson(req);
    const op = { remove: (p, id, b) => (b.from ? removeElements(p, id, b) : removeElement(p, id, b)), duplicate: (p, id, b) => (b.from ? duplicateElements(p, id, b) : duplicateElement(p, id, b)), insert: insertElement, swap: swapElements, replace: replaceElement, move: moveElements, wrap: wrapElements, unwrap: unwrapElement, batch: editElements }[b.op] || editElement;
    return op(ctx.project, b.id, b);
  },
  'PUT /api/file': async (ctx, req) => {
    const b = await readJson(req);
    return restoreFile(ctx.project, b.id, b);
  },
  'PUT /api/note': async (ctx, req) => {
    const { id, text: body } = await readJson(req);
    writeNote(ctx.project, id, body);
    return { ok: true };
  },
  'POST /api/upload': async (ctx, req, url) => {
    const q = url.searchParams;
    const box = q.has('x') ? { x: +q.get('x'), y: +q.get('y'), w: +q.get('w') || 480, h: +q.get('h') || 360 } : null;
    return { id: addImage(ctx.project, { page: q.get('page'), name: q.get('name') || '', type: req.headers['content-type'], data: await readBody(req), box }) };
  },

  'GET /api/tokens': (ctx) => {
    const tokens = allTokens(ctx.project);
    return { tokens, sets: listSets(ctx.project), version: tokensVersion(ctx.project), findings: lintTokens(ctx.project, tokens), formats: FORMATS };
  },
  'PUT /api/tokens': async (ctx, req) => setToken(ctx.project, await readJson(req)),
  'GET /api/tokens/uses': (ctx, req, url) => ({ uses: tokenUses(ctx.project, url.searchParams.get('name') || '') }),
  'PATCH /api/tokens': async (ctx, req) => {
    const { name, to, set } = await readJson(req);
    return renameToken(ctx.project, name, to, set);
  },
  'DELETE /api/tokens': async (ctx, req) => {
    const { name, set } = await readJson(req);
    removeToken(ctx.project, name, set);
    return { ok: true };
  },
  'POST /api/tokens/import': async (ctx, req) => {
    const b = await readJson(req);
    return importTokens(ctx.project, b.text || '', { set: b.set || 'tokens', mode: b.mode, hint: b.hint || '' });
  },
  'GET /api/tokens/export': (ctx, req, url) => {
    const format = url.searchParams.get('format') || 'css';
    return { format, text: exportTokens(ctx.project, allTokens(ctx.project), format), file: `taste/${EXPORT_FILE[format]}` };
  },
  'POST /api/tokens/export': async (ctx, req) => {
    const { format } = await readJson(req);
    const rel = EXPORT_FILE[format];
    if (!rel) throw new TasteError(`Unknown format "${format}".`);
    writeFile(path.join(ctx.project.root, rel), exportTokens(ctx.project, allTokens(ctx.project), format));
    return { file: `taste/${rel}` };
  },

  'GET /api/selection': (ctx) => ctx.selection || { items: [] },
  'PUT /api/selection': async (ctx, req) => {
    ctx.selection = { ...(await readJson(req)), at: Date.now() };
    return { ok: true };
  },

  'POST /api/shot': async (ctx, req) => {
    const b = await readJson(req);
    const it = item(ctx, b.id);
    if (!['html', 'jsx', 'live'].includes(it.kind)) return { path: itemPath(ctx.project, it.id), id: it.id };
    if (it.kind === 'live') await ctx.sources.ensure(it);
    const shot = await ctx.shooter.full(it, { scale: b.scale || 1, selector: b.selector });
    return { id: it.id, ...shot, url: `/shot/${encodeURI(path.relative(ctx.shooter.dir(), shot.path).split(path.sep).join('/'))}?v=${Date.now()}` };
  },
  // The layer tree of a rendered screen, or the computed styles of one element in it.
  'POST /api/inspect': async (ctx, req) => {
    const b = await readJson(req);
    const it = item(ctx, b.id);
    if (!['html', 'jsx', 'live'].includes(it.kind)) throw new TasteError(`${it.id} is not a screen.`);
    const expr = b.styles ? stylesExpression(b.selector) : treeExpression(b.selector, b.depth || 6);
    return { id: it.id, kind: it.kind, route: it.route, url: it.url, result: await ctx.shooter.evaluate(it, expr) };
  },
  // Saves screens, or one element of a screen, as image files or one PDF in ~/Downloads/Taste.
  'POST /api/export': async (ctx, req) => {
    const b = await readJson(req);
    const list = (b.ids || []).map((id) => item(ctx, id)).filter((it) => ['html', 'jsx', 'live'].includes(it.kind));
    if (!list.length) throw new TasteError('Select one or more screens to export.');
    const seenOrigins = new Set();
    for (const it of list) {
      if (it.kind !== 'live') continue;
      const origin = liveTarget(ctx.project, it).origin;
      if (!seenOrigins.has(origin)) {
        seenOrigins.add(origin);
        await ctx.sources.ensure(it);
      }
    }
    const dir = path.join(os.homedir(), 'Downloads', 'Taste');
    const name = (s) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'screen';
    const { scale, fit, label } = exportScale(b.scale);
    const format = String(b.format || 'png').toLowerCase();
    if (format === 'pdf') {
      const file = path.join(dir, `${name(b.name || (list.length === 1 ? list[0].title : ctx.project.name))}.pdf`);
      writeFile(file, await ctx.shooter.pdf(list, { scale: scale || 2 }));
      return { files: [file] };
    }
    if (format === 'svg') {
      const files = [];
      for (const it of list) {
        const markup = await ctx.shooter.evaluate(it, `(() => { const el = document.querySelector(${JSON.stringify(b.selector || 'svg')}); return el && el.tagName.toLowerCase() === 'svg' ? new XMLSerializer().serializeToString(el) : null; })()`);
        if (!markup) throw new TasteError('SVG export works on an <svg> element. Name one with node.');
        const file = path.join(dir, `${name(it.title)}${b.selector ? '-element' : ''}.svg`);
        writeFile(file, markup);
        files.push(file);
      }
      return { files };
    }
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(format)) throw new TasteError(`Taste exports png, jpg, webp, svg and pdf, not ${format}.`);
    const files = new Array(list.length);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        const it = list[i];
        const shot = await ctx.shooter.full(it, { scale: scale || 2, fit, format, selector: b.selector });
        const file = path.join(dir, `${name(it.title)}${b.selector ? '-element' : ''}@${label}.${path.extname(shot.path).slice(1)}`);
        writeFile(file, fs.readFileSync(shot.path));
        files[i] = file;
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
    return { files };
  },
  'POST /api/sync': async (ctx, req) => {
    const { page, ids } = await readJson(req);
    return { results: await ctx.live.sync({ page, ids }) };
  },
  // Opens a Chrome window to sign in to the app behind a live screen, or at a url. Answers when it is closed.
  'POST /api/signin': async (ctx, req) => {
    const { id, url } = await readJson(req);
    const at = id ? liveTarget(ctx.project, item(ctx, id)) : { origin: new URL(url).origin, path: new URL(url).pathname };
    return { origin: at.origin, results: await ctx.live.signIn(at.origin, at.path) };
  },
  'POST /api/fork': async (ctx, req) => {
    const b = await readJson(req);
    const it = item(ctx, b.id);
    await ctx.sources.ensure(it);
    try {
      return await forkLive(ctx.project, await ctx.shooter.getBrowser(), it, { as: b.as });
    } finally {
      ctx.shooter.scheduleClose();
    }
  },

  'POST /api/reveal': async (ctx, req) => {
    const { id, edit, file: exported } = await readJson(req);
    // An exported file may be revealed too; nothing else outside the project.
    const out = exported && path.dirname(exported) === path.join(os.homedir(), 'Downloads', 'Taste') ? exported : null;
    const file = out || (id ? itemPath(ctx.project, id) : ctx.project.root);
    const editor = process.env.TASTE_EDITOR;
    if (edit && editor) spawn(editor, [file], { stdio: 'ignore', detached: true }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', process.platform === 'darwin' && !edit ? ['-R', file] : [file], { stdio: 'ignore', detached: true }).unref();
    return { ok: true };
  },
};

export async function handleApi(ctx, req, res, url) {
  const key = `${req.method} ${url.pathname}`;
  const route = routes[key];
  if (!route) return sendJson(req, res, { error: 'No such endpoint.' }, 404);
  try {
    const data = await route(ctx, req, url);
    sendJson(req, res, data, 200, { etag: req.method === 'GET' && (url.pathname === '/api/state' || url.pathname === '/api/tokens') });
  } catch (e) {
    const status = e.status || (e instanceof TasteError ? 400 : 500);
    if (status === 500 && !ctx.opts.quiet) console.error(e);
    sendJson(req, res, { error: e.message }, status);
  }
}

/** GET /api/events: server-sent events, one line of JSON per change. */
export function handleEvents(ctx, req, res) {
  req.socket?.setNoDelay?.(true);
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.write('retry: 1000\n\n');
  ctx.clients.add(res);
  ctx.follow?.soon();
  if (!ctx.sseBeat) {
    ctx.sseBeat = setInterval(() => {
      for (const c of ctx.clients) {
        if (c.writableEnded || c.destroyed) ctx.clients.delete(c);
        else c.write(': keep-alive\n\n');
      }
      if (!ctx.clients.size) {
        clearInterval(ctx.sseBeat);
        ctx.sseBeat = null;
      }
    }, 25000);
    ctx.sseBeat.unref?.();
  }
  req.on('close', () => {
    ctx.clients.delete(res);
    if (!ctx.clients.size && ctx.sseBeat) {
      clearInterval(ctx.sseBeat);
      ctx.sseBeat = null;
    }
  });
}

export { text };
