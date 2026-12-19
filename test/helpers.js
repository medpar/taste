import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { init } from '../src/core/init.js';
import { loadProject } from '../src/core/project.js';

/** A throwaway project with one HTML screen, for tests. */
export function tempProject(t, files = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  init(repo, { name: 'Test', pointer: false });
  const all = { 'pages/app/home.html': '<!-- taste width=390 title="Home" -->\n<main>\n  <h1>Welcome</h1>\n  <button class="btn primary">Start</button>\n</main>\n', ...files };
  for (const [rel, body] of Object.entries(all)) {
    const abs = path.join(repo, 'taste', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return loadProject(repo);
}
