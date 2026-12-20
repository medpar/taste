import fs from 'node:fs';
import path from 'node:path';
import { annotateLines, injectAgent, isFullDocument, wrapFragment } from '../core/html.js';
import { bundleScreen, importMap, vendor } from '../core/jsx.js';
import { findItem, itemPath, pagesDir } from '../core/project.js';
import { tokensVersion } from '../core/tokens/store.js';
import { versionOf } from '../core/source.js';
import { readVersion } from '../core/versions.js';
import { isInside, mtime, parseMeta, sha1 } from '../core/util.js';
import { html, notFound, send, sendFile, text } from './respond.js';

const JS = 'text/javascript; charset=utf-8';
const htmlFrameCache = new Map(); // abs -> {key, body, etag}

/** Stylesheet URLs for a draft. A `styles=` in the screen's meta comment replaces the project list. */
function stylesFor(project, meta) {
  const list = meta.styles ? meta.styles.split(',').map((s) => `styles/${s.trim()}.css`) : project.config.styles || [];
  return list.map((s) => {
    if (/^https?:/.test(s)) return s;
    const abs = path.resolve(project.root, s);
    return `/repo/${encodeURI(path.relative(project.repo, abs))}?v=${mtime(abs)}`;
  });
}

/** GET /frame/<page>/<file>: the document an artboard iframe loads. `?v=` loads an earlier version. */
export async function serveFrame(ctx, req, res, rest, v) {
  const { project } = ctx;
  let item = null;
  try {
    item = findItem(project, rest);
  } catch {}
  if (!item || (item.kind !== 'html' && item.kind !== 'jsx')) {
    // An asset next to the screens, referenced with a relative URL.
    const abs = path.join(pagesDir(project), rest);
    return isInside(pagesDir(project), abs) ? sendFile(req, res, abs) : notFound(res);
  }
  const abs = itemPath(project, item.id);
  const read = () => (v ? readVersion(project, item.id, v) : fs.readFileSync(abs, 'utf8'));
  const tVer = tokensVersion(project);
  const base = { title: item.title, head: project.config.head || '', tokensVersion: tVer };
  if (item.kind === 'html') {
    if (!v) {
      let st;
      try {
        st = fs.statSync(abs);
      } catch {
        return notFound(res);
      }
      const useCache = st.ino > 0;
      const stylesSig = (list) => list.map((s) => (/^https?:/.test(s) ? s : `${s}:${mtime(path.resolve(project.root, s))}`)).join(',');
      const baseStylesKey = stylesSig(project.config.styles || []);
      const baseKey = `${st.ino}:${st.mtimeMs}:${st.size}:${tVer}:${item.title}:${base.head}:${baseStylesKey}`;
      let entry = useCache ? htmlFrameCache.get(abs) : null;
      const metaOk = !entry?.metaList || stylesSig(entry.metaList) === entry.metaKey;
      if (!entry || entry.baseKey !== baseKey || !metaOk) {
        const src = fs.readFileSync(abs, 'utf8');
        let metaList = null;
        let metaKey = '';
        const body = isFullDocument(src)
          ? injectAgent(annotateLines(src), versionOf(src))
          : (() => {
              const meta = parseMeta(src.slice(0, 2048));
              if (meta.styles) {
                metaList = meta.styles.split(',').map((s) => `styles/${s.trim()}.css`);
                metaKey = stylesSig(metaList);
              }
              return wrapFragment({ ...base, body: annotateLines(src), styles: stylesFor(project, meta), htmlAttrs: meta.html || '', bodyAttrs: meta.body || '', version: versionOf(src) });
            })();
        entry = { baseKey, metaList, metaKey, body, etag: `"${sha1(body).slice(0, 12)}"` };
        if (useCache) {
          if (htmlFrameCache.size > 500) htmlFrameCache.clear();
          htmlFrameCache.set(abs, entry);
        }
      }
      if (req.headers['if-none-match'] === entry.etag) return send(res, 304, '', { etag: entry.etag });
      return send(res, 200, entry.body, { 'content-type': 'text/html; charset=utf-8', etag: entry.etag });
    }
    const src = read();
    if (isFullDocument(src)) return html(res, injectAgent(annotateLines(src), versionOf(src)));
    const meta = parseMeta(src.slice(0, 2048));
    return html(res, wrapFragment({ ...base, body: annotateLines(src), styles: stylesFor(project, meta), htmlAttrs: meta.html || '', bodyAttrs: meta.body || '', version: versionOf(src) }));
  }
  const source = read();
  const meta = parseMeta(source.slice(0, 2048));
  const b = await bundleScreen(project, abs, v ? source : undefined);
  if (!v) ctx.watchInputs?.(b.inputs);
  const q = `?v=${sha1(b.js).slice(0, 10)}${v ? `&of=${encodeURIComponent(v)}` : ''}`;
  const url = `/frame-js/${encodeURI(item.id)}`;
  const css = b.css ? `<link rel="stylesheet" href="${url}.css${q}">` : '';
  return html(
    res,
    wrapFragment({ ...base, head: base.head + css, body: `<div id="root"></div>\n<script type="module" src="${url}.js${q}"></script>`, styles: stylesFor(project, meta), importMap: importMap(), version: versionOf(source) }),
  );
}

/** GET /frame-js/<page>/<file>.js|.css: the bundle of a JSX screen; `?of=` names an earlier version. */
export async function serveBundle(ctx, req, res, rest, v, headers = {}) {
  const isCss = rest.endsWith('.css');
  const id = rest.replace(/\.(js|css)$/, '');
  let item = null;
  try {
    item = findItem(ctx.project, id);
  } catch {}
  if (!item || item.kind !== 'jsx') return notFound(res);
  const b = await bundleScreen(ctx.project, itemPath(ctx.project, item.id), v ? readVersion(ctx.project, item.id, v) : undefined);
  return text(res, isCss ? b.css : b.js, isCss ? 'text/css; charset=utf-8' : JS, headers);
}

/** GET /vendor/<file>: React, built once from the project's own copy. */
export async function serveVendor(ctx, req, res, name) {
  const files = await vendor(ctx.project);
  if (!files.has(name)) return notFound(res);
  return text(res, files.get(name), JS, { 'cache-control': 'max-age=3600' });
}
