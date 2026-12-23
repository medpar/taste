import fs from 'node:fs';
import { listComponents } from '../core/components.js';
import path from 'node:path';
import { findChrome } from '../core/chrome.js';
import { listComments } from '../core/comments.js';
import { agentState } from '../core/handoff.js';
import { withLayout } from '../core/layout.js';
import { isFrame, itemPath, scan } from '../core/project.js';
import { listSets, tokensVersion } from '../core/tokens/store.js';
import { readJSON } from '../core/util.js';
import { workingList } from './api-nodes.js';

export const syncFile = (project) => path.join(project.root, '.cache', 'sync.json');

const noteCache = new Map(); // abs -> { ino, mtimeMs, size, text }
const syncCache = new Map(); // abs -> { ino, mtimeMs, size, value }

function readNoteCached(abs) {
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    noteCache.delete(abs);
    return '';
  }
  const hit = noteCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.text;
  let text = '';
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch {}
  if (noteCache.size >= 1000) noteCache.delete(noteCache.keys().next().value);
  noteCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, text });
  return text;
}

function readSyncCached(project) {
  const abs = syncFile(project);
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    syncCache.delete(abs);
    return {};
  }
  const hit = syncCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value;
  const value = readJSON(abs, {}) || {};
  if (syncCache.size >= 100) syncCache.delete(syncCache.keys().next().value);
  syncCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value });
  return value;
}

/** Pages with their items placed, as the canvas and `taste status` see them. */
export function pagesOf(project) {
  return scan(project).map((p) => withLayout(project, p));
}

/** Everything the canvas needs, in one small JSON document. */
export function buildState(ctx, prePages = null) {
  const { project } = ctx;
  const pages = prePages || pagesOf(project);
  const sync = readSyncCached(project);
  for (const p of pages) {
    for (const it of p.items) {
      if (isFrame(it.kind)) {
        it.shot = ctx.shooter.version(it.id);
        try {
          it.src = ctx.frameUrl(it);
        } catch (e) {
          it.error = e.message;
        }
        const s = sync[it.id];
        // Marked for a day, or until the person asks for a sync.
        if (s?.changedAt && s.changedAt >= (sync.$run || 0) && Date.now() - s.changedAt < 86400000) it.changed = s.changedAt;
        if (s) it.syncedAt = s.at;
        if (s?.signIn) it.signIn = true;
        if (s?.error) it.syncError = s.error;
      } else if (it.kind === 'image') it.src = `/file/${encodeURI(it.id)}?v=${it.mtime}`;
      else if (it.kind === 'note') it.text = readNoteCached(itemPath(project, it.id));
    }
  }
  return {
    project: { name: project.name, root: project.root, repo: project.repo, viewport: project.config.viewport },
    pages,
    comments: listComments(project),
    sources: Object.fromEntries(Object.entries(project.config.sources || {}).map(([k, v]) => [k, { url: v.url, start: v.start }])),
    tokens: { sets: listSets(project), version: tokensVersion(project) },
    chrome: !!findChrome(),
    syncedAt: sync.$run || null,
    live: ctx.live?.status() || null,
    working: workingList(ctx),
    agent: agentState(project),
    ...(ctx.runner ? { tasks: ctx.runner.list(), agents: ctx.runner.runnable() } : {}),
    components: listComponents(project, pages).map((c) => ({ name: c.name, file: c.file, about: c.about, link: c.link, uses: c.uses.reduce((n, u) => n + u.count, 0), screens: c.uses.map((u) => u.item) })),
  };
}
