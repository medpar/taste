import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { contrast, parseColor } from '../src/core/tokens/color.js';
import { exportTokens } from '../src/core/tokens/export.js';
import { lintTokens } from '../src/core/tokens/lint.js';
import { parseAny, parseCss } from '../src/core/tokens/parse.js';
import { renameToken } from '../src/core/tokens/rename.js';
import { allTokens, importTokens, setToken } from '../src/core/tokens/store.js';
import { tempProject } from './helpers.js';

const CSS = `:root {
  --color-text: #1a1c1f; /* Body text */
  --color-bg: #ffffff;
  --space-2: 8px;
  --radius-md: 6px;
}
.dark {
  --color-text: #ececee;
  --color-bg: #19191b;
}`;

test('reads custom properties with their scopes and comments', () => {
  const tokens = parseCss(CSS);
  const text = tokens.find((t) => t.name === '--color-text');
  assert.equal(text.value, '#1a1c1f');
  assert.equal(text.type, 'color');
  assert.equal(text.description, 'Body text');
  assert.equal(text.scopes['.dark'], '#ececee');
  assert.equal(tokens.length, 4);
});

test('reads DTCG, Tokens Studio and name/value lists', () => {
  const dtcg = parseAny(JSON.stringify({ color: { brand: { $type: 'color', $value: '#2468f2' } } }));
  assert.deepEqual([dtcg[0].name, dtcg[0].value], ['--color-brand', '#2468f2']);
  const studio = parseAny(JSON.stringify({ global: { spacing: { sm: { value: '8px', type: 'spacing' } } } }));
  assert.equal(studio[0].value, '8px');
  const list = parseAny(JSON.stringify([{ name: 'accent', value: '#ff0000' }]));
  assert.deepEqual([list[0].name, list[0].value], ['--accent', '#ff0000']);
});

test('imports, edits per theme and exports every format', (t) => {
  const project = tempProject(t);
  const r = importTokens(project, CSS, { set: 'tokens', mode: 'replace' });
  assert.equal(r.total, 4);
  setToken(project, { name: '--color-text', value: '#fafafa', scope: '.dark' });
  setToken(project, { name: '--color-accent', value: 'oklch(0.6 0.2 250)' });
  const tokens = allTokens(project);
  assert.equal(tokens.find((x) => x.name === '--color-text').scopes['.dark'], '#fafafa');

  const css = exportTokens(project, tokens, 'css');
  assert.match(css, /:root \{[^}]*--color-text: #1a1c1f;/);
  assert.match(css, /\.dark \{[^}]*--color-text: #fafafa;/);
  assert.match(exportTokens(project, tokens, 'tailwind'), /@theme/);
  assert.equal(JSON.parse(exportTokens(project, tokens, 'dtcg')).color['color-text'].$value, '#1a1c1f');
  assert.match(exportTokens(project, tokens, 'design-md'), /^---\nversion: "?alpha/);
  // What is exported can be imported again without loss.
  assert.equal(parseCss(css).length, tokens.length);
});

test('measures contrast and flags weak text', (t) => {
  assert.equal(Math.round(contrast(parseColor('#000'), parseColor('#fff'))), 21);
  const project = tempProject(t);
  importTokens(project, ':root { --text: #c9c9c9; --bg: #ffffff; --surface: #ffffff; }', { mode: 'replace' });
  const findings = lintTokens(project, allTokens(project));
  assert.ok(findings.some((f) => f.rule === 'contrast' && f.level === 'warn'));
  assert.ok(findings.some((f) => f.rule === 'duplicate'));
});

test('a rename reaches every screen and stylesheet that uses the token', (t) => {
  const project = tempProject(t, {
    'styles/app.css': '.a { color: var(--color-text); } .b { color: var(--color-text-2); }',
    'pages/app/one.html': '<p style="color: var(--color-text)">Hi</p>',
  });
  importTokens(project, CSS + '\n:root { --color-text-2: #555; }', { set: 'tokens', mode: 'replace' });
  const r = renameToken(project, '--color-text', '--ink');
  assert.deepEqual(r.files.sort(), ['pages/app/one.html', 'styles/app.css']);
  const tokens = allTokens(project);
  assert.equal(tokens.find((x) => x.name === '--ink').scopes['.dark'], '#ececee');
  assert.ok(!tokens.some((x) => x.name === '--color-text'));
  const css = fs.readFileSync(path.join(project.root, 'styles/app.css'), 'utf8');
  assert.match(css, /var\(--ink\)/);
  assert.match(css, /var\(--color-text-2\)/, 'a longer name that starts the same is left alone');
  assert.throws(() => renameToken(project, '--ink', '--color-text-2'), /already exists/);
});
