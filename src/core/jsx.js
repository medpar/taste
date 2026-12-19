import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { annotateJsx } from './html.js';
import { pagesDir } from './project.js';
import { TasteError, exists, mtime, sha1 } from './util.js';

/**
 * JSX and TSX screens. A screen is bundled on demand with esbuild; React comes
 * from the project and is built once into shared modules, so thirty artboards
 * load one copy of it.
 */

const VENDOR = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'];
const vendorName = (id) => id.replace(/\//g, '_') + '.js';

export const importMap = () =>
  `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(VENDOR.map((id) => [id, '/vendor/' + vendorName(id)])) })}</script>`;

let esbuildPromise;
function esbuild(project) {
  esbuildPromise ??= (async () => {
    try {
      return await import('esbuild');
    } catch {}
    try {
      const req = createRequire(path.join(project.repo, 'package.json'));
      return await import(pathToFileURL(req.resolve('esbuild')).href);
    } catch {}
    throw new TasteError('JSX screens need esbuild. Run `npm install` in the Taste folder.');
  })();
  return esbuildPromise;
}

const vendorCache = new Map();

/** @returns {Promise<Map<string, string>>} file name to source */
export function vendor(project) {
  if (!vendorCache.has(project.repo)) {
    const p = buildVendor(project);
    p.catch(() => vendorCache.delete(project.repo));
    vendorCache.set(project.repo, p);
  }
  return vendorCache.get(project.repo);
}

async function buildVendor(project) {
  const es = await esbuild(project);
  const req = createRequire(path.join(project.repo, 'package.json'));
  const stubs = {};
  for (const id of VENDOR) {
    let keys;
    try {
      keys = Object.keys(req(id)).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'default');
    } catch {
      throw new TasteError(`JSX screens need "${id.split('/')[0]}" installed in ${project.repo}. Use .html screens in a project without React.`);
    }
    stubs[id] = `import * as m from ${JSON.stringify(id)}; const x = m.default ?? m; export default x; export const { ${keys.join(', ')} } = x;`;
  }
  const res = await es.build({
    entryPoints: Object.fromEntries(VENDOR.map((id) => [vendorName(id).slice(0, -3), 'taste-vendor:' + id])),
    bundle: true,
    format: 'esm',
    splitting: true,
    write: false,
    outdir: '/vendor',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    absWorkingDir: project.repo,
    logLevel: 'silent',
    plugins: [
      {
        name: 'taste-vendor',
        setup(b) {
          b.onResolve({ filter: /^taste-vendor:/ }, (a) => ({ path: a.path.slice(13), namespace: 'taste-vendor' }));
          b.onLoad({ filter: /.*/, namespace: 'taste-vendor' }, (a) => ({ contents: stubs[a.path], resolveDir: project.repo, loader: 'js' }));
        },
      },
    ],
  });
  return new Map(res.outputFiles.map((f) => [path.basename(f.path), f.text]));
}

const FONT_STUB = 'module.exports = new Proxy({}, { get: () => () => ({ className: "", variable: "", style: {} }) });';
const STUBS = {
  'next/link':
    'import React from "react"; export default function Link({ children, prefetch, replace, scroll, shallow, legacyBehavior, passHref, ...p }) { return React.createElement("a", p, children); }',
  'next/image':
    'import React from "react"; export default function Image({ priority, fill, placeholder, blurDataURL, quality, loader, unoptimized, src, ...p }) { return React.createElement("img", { ...p, src: src && typeof src === "object" ? src.src : src, style: fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...p.style } : p.style }); }',
  'next/navigation':
    'export const usePathname = () => location.pathname; export const useSearchParams = () => new URLSearchParams(location.search); export const useParams = () => ({}); export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }); export const redirect = () => {}; export const notFound = () => {};',
  'next/dynamic':
    'import React from "react"; export default function dynamic(load) { const C = React.lazy(() => Promise.resolve(load()).then((m) => (m && m.default ? m : { default: m }))); return (p) => React.createElement(React.Suspense, { fallback: null }, React.createElement(C, p)); }',
  'next/head': 'export default function Head() { return null; }',
  'next/script': 'export default function Script() { return null; }',
  'server-only': '',
  'client-only': '',
};

const EXT = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js'];
const probe = (base) => EXT.map((e) => base + e).find((p) => exists(p) && fs.statSync(p).isFile());

/**
 * A screen may be a module with a default export, or just imports followed by
 * one JSX root. The second form is what design tools paste; wrap it.
 */
function asModule(src) {
  if (/\bexport\s+default\b/.test(src)) return src;
  const imports = [];
  const body = src.replace(/^[ \t]*import\s[^;]*?;[ \t]*$/gm, (m) => {
    imports.push(m.trim());
    return '';
  });
  return `${imports.join(' ')} export default function Screen() { return (<>${body}</>); }`;
}

function plugin(project, source) {
  const alias = Object.entries(project.config.jsx?.alias || {}).map(([from, to]) => [from, path.resolve(project.root, to)]);
  const screens = pagesDir(project) + path.sep;
  return {
    name: 'taste',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.path in STUBS) return { path: a.path, namespace: 'taste-stub' };
        if (a.path.startsWith('next/font/')) return { path: 'next/font', namespace: 'taste-stub' };
        for (const [from, dir] of alias) {
          if (!a.path.startsWith(from)) continue;
          const hit = probe(path.join(dir, a.path.slice(from.length)));
          if (hit) return { path: hit };
          return { errors: [{ text: `${a.path} not found in ${path.relative(project.repo, dir)}/` }] };
        }
        return null;
      });
      b.onLoad({ filter: /.*/, namespace: 'taste-stub' }, (a) =>
        a.path === 'next/font' ? { contents: FONT_STUB, loader: 'js' } : { contents: STUBS[a.path], loader: 'js', resolveDir: project.repo },
      );
      b.onLoad({ filter: /\.[jt]sx$/ }, (a) => {
        if (!a.path.startsWith(screens)) return null;
        const text = source && a.path === source.file ? source.text : fs.readFileSync(a.path, 'utf8');
        return { contents: asModule(annotateJsx(text)), loader: 'tsx', resolveDir: path.dirname(a.path) };
      });
    },
  };
}

const cache = new Map();

const failure = (msg) =>
  `const el = document.getElementById("root"); el.innerHTML = '<pre class="taste-error"></pre>'; el.firstChild.textContent = ${JSON.stringify(msg)};`;

/** @returns {Promise<{js: string, css: string, inputs: string[], error?: string}>} */
export async function bundleScreen(project, file, text) {
  // `text` renders an earlier version of the screen in place of the file.
  const key = text == null ? file : `${file}@${sha1(text)}`;
  const hit = cache.get(key);
  const sig = (inputs) => inputs.map(mtime).join(',');
  if (hit && hit.sig === sig(hit.inputs)) return hit;
  let out;
  try {
    const es = await esbuild(project);
    await vendor(project);
    const tsconfig = project.config.jsx?.tsconfig ? path.resolve(project.root, project.config.jsx.tsconfig) : probe(path.join(project.repo, 'tsconfig.json'));
    const res = await es.build({
      stdin: {
        contents: `import Screen from ${JSON.stringify(file)}; import { createElement } from "react"; import { createRoot } from "react-dom/client"; createRoot(document.getElementById("root")).render(createElement(Screen));`,
        resolveDir: path.dirname(file),
        loader: 'js',
      },
      bundle: true,
      format: 'esm',
      write: false,
      outdir: '/out',
      metafile: true,
      jsx: 'automatic',
      external: VENDOR,
      absWorkingDir: project.repo,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      ...(tsconfig ? { tsconfig } : {}),
      loader: { '.svg': 'dataurl', '.png': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl', '.woff': 'empty', '.woff2': 'empty', '.css': project.config.jsx?.css === false ? 'empty' : 'css' },
      plugins: [plugin(project, text == null ? null : { file, text })],
    });
    const inputs = Object.keys(res.metafile.inputs)
      .filter((p) => !p.includes(':') && !p.includes('node_modules'))
      .map((p) => path.resolve(project.repo, p));
    if (!inputs.includes(file)) inputs.push(file);
    out = { js: res.outputFiles.find((f) => f.path.endsWith('.js'))?.text || '', css: res.outputFiles.find((f) => f.path.endsWith('.css'))?.text || '', inputs };
  } catch (e) {
    const msg = e.errors?.length ? e.errors.map((x) => `${x.location ? `${x.location.file}:${x.location.line}: ` : ''}${x.text}`).join('\n') : e.message;
    out = { js: failure(msg), css: '', inputs: hit?.inputs || [file], error: msg };
  }
  out.sig = sig(out.inputs);
  if (text != null) for (const k of cache.keys()) if (k.startsWith(`${file}@`) && cache.size > 40) cache.delete(k);
  cache.set(key, out);
  return out;
}

/** Screens whose bundle includes `changed`. The watcher uses it to reload only those frames. */
export function dependents(changed) {
  return [...cache.entries()].filter(([, v]) => v.inputs.includes(changed)).map(([file]) => file);
}
