import path from 'node:path';
import { snapshot } from './capture.js';
import { formatHtml } from './html.js';
import { liveTarget, pagesDir } from './project.js';
import fs from 'node:fs';
import { TasteError, exists, slug, writeFile } from './util.js';

/**
 * Turns a live screen into a draft: the rendered DOM becomes an HTML file an
 * agent can edit, and the app's CSS is saved once per source in
 * taste/styles/<source>.css. The draft keeps the app's own class names, which
 * is what makes it cheap to bring back.
 */

const HEAD = (origin) => `/* Captured from ${origin} by \`taste fork\`. Generated: do not edit, and do not read it into an agent's context. */\n`;

/**
 * Where a fork's CSS goes: the source's sheet when it holds the same CSS, or
 * when there is none yet; otherwise the next free <source>-2.css, so a route
 * that ships other CSS never changes how earlier drafts look.
 */
function sheetFor(project, base, content) {
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    const file = path.join(project.root, 'styles', `${name}.css`);
    if (!exists(file)) return { name, file, write: true };
    const old = fs.readFileSync(file, 'utf8');
    if (old.slice(old.indexOf('\n') + 1) === content) return { name, file, write: false };
  }
}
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
  const css = `${snap.css}\n`;
  const { name: sheet, file: sheetFile, write } = sheetFor(project, slug(item.source || new URL(origin).host), css);
  if (write) writeFile(sheetFile, HEAD(origin) + css);

  const base = slug(as || item.file.replace(/\.live\.json$/, ''));
  let file = `${base}.html`;
  for (let n = 2; exists(path.join(pagesDir(project), item.page, file)); n++) file = `${base}-${n}.html`;
  const meta = [`width=${width}`, `styles=${sheet}`, `from=${item.id}`, snap.htmlAttrs ? `html='${snap.htmlAttrs.replace(/'/g, '&#39;')}'` : '', snap.bodyAttrs ? `body='${snap.bodyAttrs.replace(/'/g, '&#39;')}'` : '']
    .filter(Boolean)
    .join(' ');
  writeFile(path.join(pagesDir(project), item.page, file), `<!-- taste ${meta} -->\n${formatHtml(snap.html)}`);
  return { id: `${item.page}/${file}`, path: path.relative(project.repo, path.join(pagesDir(project), item.page, file)), styles: `taste/styles/${sheet}.css` };
}
