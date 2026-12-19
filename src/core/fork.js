import path from 'node:path';
import { snapshot } from './capture.js';
import { formatHtml } from './html.js';
import { liveTarget, pagesDir } from './project.js';
import { TasteError, exists, slug, writeFile } from './util.js';

/**
 * Turns a live screen into a draft: the rendered DOM becomes an HTML file an
 * agent can edit, and the app's CSS is saved once per source in
 * taste/styles/<source>.css. The draft keeps the app's own class names, which
 * is what makes it cheap to bring back.
 */
export async function forkLive(project, browser, item, { as } = {}) {
  if (item.kind !== 'live') throw new TasteError(`${item.id} is not a live screen. Only live screens can be forked.`);
  const { origin, path: route } = liveTarget(project, item);
  const width = item.w || item.width || project.config.viewport.width;
  const page = await browser.newPage({ width, height: item.h || item.height || project.config.viewport.height });
  let snap;
  try {
    await page.goto(origin + route, { settle: item.wait ?? 300 });
    snap = await snapshot(page);
  } finally {
    await page.close();
  }
  const sheet = slug(item.source || new URL(origin).host);
  writeFile(path.join(project.root, 'styles', `${sheet}.css`), `/* Captured from ${origin} by \`taste fork\`. Generated: do not edit, and do not read it into an agent's context. */\n${snap.css}\n`);

  const base = slug(as || item.file.replace(/\.live\.json$/, ''));
  let file = `${base}.html`;
  for (let n = 2; exists(path.join(pagesDir(project), item.page, file)); n++) file = `${base}-${n}.html`;
  const meta = [`width=${width}`, `styles=${sheet}`, `from=${item.id}`, snap.htmlAttrs ? `html='${snap.htmlAttrs.replace(/'/g, '&#39;')}'` : '', snap.bodyAttrs ? `body='${snap.bodyAttrs.replace(/'/g, '&#39;')}'` : '']
    .filter(Boolean)
    .join(' ');
  writeFile(path.join(pagesDir(project), item.page, file), `<!-- taste ${meta} -->\n${formatHtml(snap.html)}`);
  return { id: `${item.page}/${file}`, path: path.relative(project.repo, path.join(pagesDir(project), item.page, file)), styles: `taste/styles/${sheet}.css` };
}
