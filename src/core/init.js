import fs from 'node:fs';
import path from 'node:path';
import { ROOT_POINTER, projectGuide } from './guide.js';
import { CONFIG, DIR, loadProject } from './project.js';
import { importTokens } from './tokens/store.js';
import { TasteError, exists, mkdirp, readJSON, writeFile, writeJSON } from './util.js';

const CSS_CANDIDATES = ['app/globals.css', 'src/app/globals.css', 'src/index.css', 'src/styles/globals.css', 'styles/globals.css', 'src/styles.css', 'src/app.css'];

function guessSource(repo) {
  const pkg = readJSON(path.join(repo, 'package.json'), {}) || {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (!pkg.scripts?.dev) return null;
  const port = deps.next ? 3000 : deps.vite || deps.astro ? (deps.astro ? 4321 : 5173) : 3000;
  return { app: { url: `http://localhost:${port}`, start: 'npm run dev' } };
}

/**
 * Creates taste/ in a project: config, folders, the agent guide, and a first
 * token set read from the project's global stylesheet when there is one.
 */
export function init(repo, { name, pointer = true } = {}) {
  const root = path.join(repo, DIR);
  if (exists(path.join(root, CONFIG))) throw new TasteError(`${root} already exists.`);
  const sources = guessSource(repo) || {};
  const config = {
    name: name || path.basename(repo),
    viewport: { width: 1440, height: 900 },
    sources,
    styles: [],
    public: exists(path.join(repo, 'public')) ? ['../public'] : [],
  };
  writeJSON(path.join(root, CONFIG), config);
  for (const d of ['pages/screens', 'tokens', 'comments', 'kit']) mkdirp(path.join(root, d));
  writeFile(path.join(root, '.gitignore'), '.cache/\n');
  const project = loadProject(root);
  writeFile(path.join(root, 'AGENTS.md'), projectGuide(project));

  const done = [`Created ${path.relative(process.cwd(), root) || DIR}/`];
  const css = CSS_CANDIDATES.map((c) => path.join(repo, c)).find(exists);
  if (css) {
    try {
      const r = importTokens(project, fs.readFileSync(css, 'utf8'), { set: 'tokens', hint: css });
      done.push(`Imported ${r.total} tokens from ${path.relative(repo, css)}`);
    } catch {}
  }
  if (pointer) {
    for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
      const file = path.join(repo, f);
      if (!exists(file)) continue;
      const cur = fs.readFileSync(file, 'utf8');
      if (cur.includes('taste/AGENTS.md')) continue;
      fs.writeFileSync(file, cur.replace(/\n*$/, '\n') + ROOT_POINTER);
      done.push(`Added a pointer to ${f}`);
    }
  }
  if (Object.keys(sources).length) done.push(`Guessed the app at ${sources.app.url}; edit taste/taste.json if that is wrong`);
  return { root, done };
}

/** Finds the routes of a Next.js app-router project. Dynamic segments are skipped: they need real ids. */
export function discoverRoutes(repo) {
  const base = ['app', 'src/app'].map((d) => path.join(repo, d)).find(exists);
  if (!base) throw new TasteError('No app/ folder found. Route discovery reads a Next.js app router; add live screens by hand with `taste add live` otherwise.');
  const routes = [];
  const walk = (dir, segs) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) {
        if (f.name.startsWith('_') || f.name.startsWith('.') || f.name === 'api' || f.name.startsWith('@')) continue;
        const group = /^\(.*\)$/.test(f.name);
        walk(path.join(dir, f.name), group ? segs : [...segs, f.name]);
      } else if (/^page\.(tsx|jsx|js|ts|mdx)$/.test(f.name)) {
        if (segs.some((s) => s.startsWith('['))) continue;
        routes.push('/' + segs.join('/'));
      }
    }
  };
  walk(base, []);
  return routes.sort();
}
