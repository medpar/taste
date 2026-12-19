import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { findChrome } from '../src/core/chrome.js';
import { exportModule, toJsx } from '../src/core/code.js';
import { linkComponent, listComponents, updateProps, writeComponent } from '../src/core/components.js';
import { moveElements, replaceElement } from '../src/core/elements.js';
import { addDraft } from '../src/core/items.js';
import { orderPages, setPageIcon } from '../src/core/pages.js';
import { scan } from '../src/core/project.js';
import { toSelector } from '../src/core/query.js';
import { setJsxStyle } from '../src/core/jsxstyle.js';
import { tempProject } from './helpers.js';

const read = (project, rel) => fs.readFileSync(path.join(project.root, rel), 'utf8');

test('a node reference becomes a selector', () => {
  assert.equal(toSelector('@12:340'), '[data-tl="12:340"]');
  assert.equal(toSelector('@12'), '[data-tl^="12:"]');
  assert.equal(toSelector('.card > h2'), '.card > h2');
});

test('JSX style objects keep the entries they do not change', () => {
  const head = `<div layer-name="Flow" style={{ display: 'flex', gap: 24, ...base, width: size }}`;
  assert.equal(setJsxStyle(head, { gap: '32px', 'background-color': 'var(--bg)' }), `<div layer-name="Flow" style={{ display: 'flex', gap: 32, ...base, width: size, backgroundColor: 'var(--bg)' }}`);
  assert.equal(setJsxStyle('<span className="a"', { opacity: '0.5', lineHeight: '20px' }), `<span className="a" style={{ opacity: 0.5, lineHeight: '20px' }}`);
  assert.equal(setJsxStyle(`<b style={{ gap: 2 }}`, { gap: null }), '<b');
  assert.throws(() => setJsxStyle(`<b style={{ [key]: 1 }}`, { gap: '1px' }), /cannot rewrite/);
});

test('HTML becomes JSX for the codebase', () => {
  const jsx = toJsx('<label for="n" class="f" style="font-size: 12px; line-height: 1.4; --gap: 4px">Name<br><input readonly tabindex="2"></label><!-- end -->');
  assert.equal(jsx, `<label htmlFor="n" className="f" style={{ fontSize: 12, lineHeight: '1.4', '--gap': '4px' }}>Name<br /><input readOnly tabIndex="2" /></label>{/* end */}`);
  assert.match(exportModule({ code: '<p class="x">Hi</p>', jsx: false, name: 'hero card' }), /^export default function HeroCard\(\) \{\n {2}return \(\n {4}<p className="x">Hi<\/p>/);
});

test('elements move together, re-indented, and can be replaced', (t) => {
  const project = tempProject(t, { 'pages/app/list.html': '<main>\n  <ul>\n    <li>One</li>\n    <li>Two</li>\n  </ul>\n  <section>\n    <p>Tail</p>\n  </section>\n</main>\n' });
  const id = 'app/list.html';
  let src = read(project, 'pages/' + id);
  const at = (s, n = 0) => {
    let i = -1;
    for (let k = 0; k <= n; k++) i = src.indexOf(s, i + 1);
    return i;
  };
  moveElements(project, id, { from: [{ at: at('<li>'), tag: 'li' }, { at: at('<li>', 1), tag: 'li' }], to: { at: at('<section'), tag: 'section' }, where: 'inside' });
  src = read(project, 'pages/' + id);
  assert.equal(src, '<main>\n  <ul>\n  </ul>\n  <section>\n    <p>Tail</p>\n    <li>One</li>\n    <li>Two</li>\n  </section>\n</main>\n');
  replaceElement(project, id, { at: at('<p>'), tag: 'p', html: '<h2>\n  Head\n</h2>' });
  assert.match(read(project, 'pages/' + id), / {4}<h2>\n {6}Head\n {4}<\/h2>/);
  assert.throws(() => moveElements(project, id, { from: [{ at: at('<section'), tag: 'section' }], to: { at: read(project, 'pages/' + id).indexOf('<li>'), tag: 'li' } }), /inside itself/);
});

test('JSX drafts, page icons and dividers', (t) => {
  const project = tempProject(t, { 'pages/b/x.html': '<p>x</p>' });
  const id = addDraft(project, { page: 'app', title: 'Hero', width: 800, jsx: "import Button from '@kit/Button';\n<main layer-name=\"Hero\"><Button /></main>" });
  assert.equal(read(project, 'pages/' + id), "import Button from '@kit/Button';\n// taste width=800 title=\"Hero\"\n<main layer-name=\"Hero\"><Button /></main>\n");
  assert.equal(scan(project).flatMap((p) => p.items).find((i) => i.id === id).width, 800);
  setPageIcon(project, 'app', 'arrow');
  assert.throws(() => setPageIcon(project, 'app', 'rocket'), /Unknown icon/);
  orderPages(project, ['app', 'divider', 'b']);
  const [a, b] = scan(project);
  assert.deepEqual([a.slug, a.icon, a.divider, b.slug, b.divider], ['app', 'arrow', false, 'b', true]);
});

test('kit components: list, write, link, and the props of their instances', (t) => {
  const project = tempProject(t, { 'pages/app/home.tsx': "import Button from '@kit/Button';\n<main>\n  <Button label=\"Go\" size={2} />\n  <Button label=\"Stop\" />\n</main>\n" });
  writeComponent(project, { code: '// A button.\nexport default function Button({ label = "Go", size = 1, tone }: { label?: string; size?: number; tone?: string }) {\n  return <button>{label}</button>;\n}\n' });
  const [btn] = listComponents(project);
  assert.equal(btn.name, 'Button');
  assert.equal(btn.about, 'A button.');
  assert.deepEqual(btn.uses, [{ item: 'app/home.tsx', count: 2 }]);
  assert.match(btn.props, /label = "Go"/);
  linkComponent(project, 'Button', { filePath: 'src/ui/Button.tsx', exportName: 'default' });
  assert.equal(listComponents(project)[0].link.filePath, 'src/ui/Button.tsx');
  assert.throws(() => linkComponent(project, 'Button', { filePath: 'x' }), /exportName/);
  assert.throws(() => writeComponent(project, { code: 'const x = 1' }), /export default function/);

  updateProps(project, 'app/home.tsx', { component: 'Button', index: 1, props: { label: 'Halt', tone: 'danger', wide: true, count: 3 } });
  updateProps(project, 'app/home.tsx', { component: 'Button', line: 3, resetProps: ['size'] });
  assert.equal(read(project, 'pages/app/home.tsx'), "import Button from '@kit/Button';\n<main>\n  <Button label=\"Go\" />\n  <Button label=\"Halt\" tone=\"danger\" wide count={3} />\n</main>\n");
});

test('node tools read and change a rendered screen', { skip: !findChrome() && 'needs Chrome' }, async (t) => {
  const project = tempProject(t, { 'pages/app/home.html': '<!-- taste width=390 -->\n<main data-layer="Screen">\n  <h1 class="title">Welcome</h1>\n  <p class="lead" style="color: var(--ink)">Hello</p>\n</main>\n', 'styles/base.css': ':root { --ink: #102030; }' });
  const config = path.join(project.root, 'taste.json');
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), styles: ['styles/base.css'] }));
  const { loadProject } = await import('../src/core/project.js');
  const p = loadProject(project.repo);
  const nodes = await import('../src/ops/nodes.js');
  const edit = await import('../src/ops/edit.js');

  const tree = await nodes.tree(p, { items: ['home'] });
  assert.match(tree, /h1\.title \d+x\d+ @3:\d+ "Welcome"/);
  const found = await nodes.find(p, { item: 'home', filters: [{ styleName: 'color', styleValue: '--ink' }] });
  assert.match(found, /1 match in 1 screen\napp\/home\.html {2}@4:\d+ {2}p\.lead/);
  await edit.updateStyles(p, { item: 'home', updates: [{ nodes: ['@3'], styles: { 'font-size': '40px' } }] });
  await edit.setText(p, { item: 'home', updates: [{ nodes: ['.lead'], text: 'Hi there' }] });
  await edit.duplicate(p, { item: 'home', nodes: ['.lead'] });
  await edit.move(p, { item: 'home', nodes: ['h1'], after: '.lead:last-child' });
  assert.equal(
    read(p, 'pages/app/home.html'),
    '<!-- taste width=390 -->\n<main data-layer="Screen">\n  <p class="lead" style="color: var(--ink)">Hi there</p>\n  <p class="lead" style="color: var(--ink)">Hi there</p>\n  <h1 class="title" style="font-size: 40px">Welcome</h1>\n</main>\n',
  );
  assert.match(await nodes.styles(p, { item: 'home', nodes: ['h1'] }), /font-size: 40px/);
});
