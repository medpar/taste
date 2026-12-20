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

/** Pages with their items placed, as the canvas and `taste status` see them. */
export function pagesOf(project) {
  return scan(project).map((p) => withLayout(project, p));
}

/** Everything the canvas needs, in one small JSON document. */
export function buildState(ctx) {
  const { project } = ctx;
  const pages = pagesOf(project);
  const sync = readJSON(syncFile(project), {}) || {};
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
        if (s && s.changed && s.run === sync.$run) it.changed = true;
        if (s) it.syncedAt = s.at;
      } else if (it.kind === 'image') it.src = `/file/${encodeURI(it.id)}?v=${it.mtime}`;
      else if (it.kind === 'note') {
        try {
          it.text = fs.readFileSync(itemPath(project, it.id), 'utf8');
        } catch {
          it.text = '';
        }
      }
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
    working: workingList(ctx),
    agent: agentState(project),
    components: listComponents(project).map((c) => ({ name: c.name, file: c.file, about: c.about, link: c.link, uses: c.uses.reduce((n, u) => n + u.count, 0), screens: c.uses.map((u) => u.item) })),
  };
}
