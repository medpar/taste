import fs from 'node:fs';
import path from 'node:path';
import { elementSource, exportModule } from '../core/code.js';
import { formatStyles, formatTree } from '../core/inspect.js';
import { toSelector } from '../core/query.js';
import { isFrame, itemPath, resolveItem, scan } from '../core/project.js';
import { TasteError, exists } from '../core/util.js';
import { call, withServer } from './remote.js';

/**
 * Reading screens element by element: what the node tools of the MCP do
 * before they change anything. Elements are named by `@line:offset` (from the
 * layer tree) or a CSS selector, inside one screen (`item`).
 */

export const screenOf = (project, ref) => {
  const it = resolveItem(project, ref);
  if (!isFrame(it.kind)) throw new TasteError(`${it.id} is not a screen.`);
  return it;
};

/** Asks a question of a headless render of one screen. */
export const query = (project, id, body) => withServer(project, (url) => call(url, 'POST', '/api/query', { id, ...body })).then((r) => r.result);

export const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

export function line(n) {
  const where = `${n.w}x${n.h} at ${n.x},${n.y}`;
  const name = `${n.tag}${n.cls ? '.' + n.cls.split(' ').slice(0, 3).join('.') : ''}${n.layer ? ` [${n.layer}]` : ''}`;
  return `${n.ref || '(rendered by a component)'}  ${name}  ${where}${n.text ? `  "${n.text.slice(0, 80)}"` : ''}`;
}

/** The layer trees of one or more screens, or under one element of a screen. */
export async function tree(project, { items, item, node, depth }) {
  const ids = list(items).concat(list(item));
  if (!ids.length) throw new TasteError('Name at least one screen.');
  const resolved = ids.map((ref) => screenOf(project, ref));
  const d = Math.min(+depth || 6, 12);
  return withServer(project, async (url) => {
    const out = [];
    for (const it of resolved) {
      let selector = node;
      if (node?.startsWith('@')) {
        // The reference may predate an edit; ask the render where the element is now.
        const { result: [r] } = await call(url, 'POST', '/api/query', { id: it.id, kind: 'nodes', refs: [node] });
        if (r.error) throw new TasteError(r.error);
        selector = r.nodes[0].ref || node;
      }
      const r = await call(url, 'POST', '/api/inspect', { id: it.id, selector: selector && toSelector(selector), styles: false, depth: d });
      out.push(formatTree(it, r.result));
    }
    return out.join('\n\n');
  });
}

export async function children(project, { item, nodes }) {
  const it = screenOf(project, item);
  const res = await query(project, it.id, { kind: 'children', refs: list(nodes).length ? list(nodes) : ['body'] });
  return res
    .map((r) => (r.error ? `${r.ref}: ${r.error}` : [`${it.id} ${r.ref} (${r.children.length} children)`, ...r.children.map((c) => `  ${line(c)}  (${c.rx},${c.ry} in parent${c.children ? `, ${c.children} children` : ''})`)].join('\n')))
    .join('\n\n');
}

/** Size, position, parent, children, text and source line of each node. */
export async function info(project, { item, nodes, all }) {
  const it = screenOf(project, item);
  const res = await query(project, it.id, { kind: 'nodes', refs: list(nodes), all });
  const out = [];
  for (const r of res) {
    if (r.error) {
      out.push(`${r.ref}: ${r.error}`);
      continue;
    }
    for (const n of r.nodes) {
      out.push(line(n));
      const ln = n.ref ? n.ref.slice(1).split(':')[0] : null;
      out.push(`  in ${it.id}${ln ? ` line ${ln}` : ''}   parent ${n.parent}   ${n.children} children${n.kids.length ? `: ${n.kids.slice(0, 12).join(' ')}${n.kids.length > 12 ? ' …' : ''}` : ''}`);
      if (n.id) out.push(`  id="${n.id}"`);
      if (n.style) out.push(`  style="${n.style.slice(0, 300)}"`);
      if (n.src) out.push(`  src ${n.src}`);
    }
  }
  return out.join('\n');
}

export async function styles(project, { item, nodes }) {
  const it = screenOf(project, item);
  const refs = list(nodes);
  if (!refs.length) throw new TasteError('Name at least one element.');
  const res = await query(project, it.id, { kind: 'styles', refs });
  return res.map((r, i) => formatStyles(it, refs[i], r)).join('\n\n');
}

/** The screens a search covers: one screen, one page, or every draft. */
function screensFor(project, { item, page, live }) {
  if (item) return [screenOf(project, item)];
  const pages = scan(project).filter((p) => !page || p.slug === page);
  if (page && !pages.length) throw new TasteError(`No page "${page}".`);
  return pages.flatMap((p) => p.items).filter((i) => (live || page ? isFrame(i.kind) : i.kind === 'html' || i.kind === 'jsx'));
}

/** Elements by text and computed style, across screens. */
export async function find(project, { item, page, within, textValue, filters = [], live, limit = 60 }) {
  if (!textValue && !filters.length) throw new TasteError('Give textValue, filters, or both.');
  const screens = screensFor(project, { item, page, live });
  const results = new Array(screens.length);
  await withServer(project, async (url) => {
    let next = 0;
    const worker = async () => {
      while (next < screens.length) {
        const i = next++;
        const it = screens[i];
        results[i] = await call(url, 'POST', '/api/query', { id: it.id, kind: 'find', args: { textValue, filters, within: item ? within : undefined } })
          .then((x) => x.result)
          .catch((e) => ({ error: e.message }));
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, screens.length) }, worker));
  });
  const lines = [];
  let total = 0;
  const by = [];
  for (let i = 0; i < screens.length; i++) {
    const it = screens[i];
    const r = results[i];
    if (r.error) {
      if (item) throw new TasteError(r.error);
      continue;
    }
    if (!r.total) continue;
    total += r.total;
    by.push(`${it.id}: ${r.total}`);
    for (const n of r.nodes) {
      if (lines.length >= limit) break;
      lines.push(`${it.id}  ${line(n)}  ${n.matched.map((m) => (m.textValue ? `text "${m.textValue.slice(0, 40)}"` : `${m.styleName}: ${m.styleValue}`)).join(', ')}`);
    }
  }
  if (!total) return `Nothing matches in ${screens.length} screen${screens.length === 1 ? '' : 's'}.`;
  return [`${total} match${total === 1 ? '' : 'es'} in ${by.length} screen${by.length === 1 ? '' : 's'}${total > lines.length ? ` (first ${lines.length} shown)` : ''}`, ...lines, '', 'By screen:', ...by.map((b) => '  ' + b)].join('\n');
}

/** Resolves element references to the opening-tag offsets edits need. */
export async function resolve(project, id, refs, { all = false } = {}) {
  const res = await query(project, id, { kind: 'nodes', refs, all });
  const out = [];
  for (const r of res) {
    if (r.error) throw new TasteError(`${id}: ${r.error}`);
    for (const n of r.nodes) {
      if (!n.ref) throw new TasteError(`${r.ref} in ${id} is drawn by a component, not by the screen file. Change the component (taste_component_write) or its props (taste_update_props).`);
      const [ln, at] = n.ref.slice(1).split(':').map(Number);
      out.push({ ref: r.ref, at, line: ln, tag: n.tag });
    }
  }
  return out;
}

/** An element's markup from the file, or a React module made from it (`format: "jsx"`). */
export async function code(project, { item, node, format = 'source' }) {
  const it = screenOf(project, item);
  if (it.kind === 'live') throw new TasteError('A live screen has no source file here. Fork it (taste_fork) to get an editable draft.');
  const [target] = node ? await resolve(project, it.id, [node]) : [null];
  if (!target) {
    const src = fs.readFileSync(itemPath(project, it.id), 'utf8');
    return format === 'jsx' && it.kind === 'html' ? exportModule({ code: src, jsx: false, name: it.title }) : src;
  }
  const s = elementSource(project, it.id, target);
  if (format === 'jsx') return exportModule({ ...s, name: node.startsWith('@') ? it.title : node });
  return `${it.id} line ${s.line}\n${s.code}`;
}

/** Fonts the screen uses and whether each is available, plus any families asked about. */
export async function fonts(project, { item, families = [] }) {
  const it = item ? screenOf(project, item) : screensFor(project, {})[0];
  if (!it) throw new TasteError('There is no screen to read fonts from.');
  const r = await query(project, it.id, { kind: 'fonts', args: { families: list(families) } });
  const lines = [`Fonts on ${it.id}:`];
  const state = { system: 'the system font', loaded: 'loaded by the page', installed: 'installed on this machine only', '': 'missing, shown in a fallback' };
  for (const u of r.used) lines.push(`  ${u.family.padEnd(28)} ${state[u.available]}  weights ${u.weights.join(', ')}  (${u.elements} elements)`);
  for (const a of r.asked) lines.push(`${a.family}: ${a.available ? state[a.available] : 'not available'}${a.faces.length ? `  faces ${a.faces.map((f) => `${f.weight} ${f.style}`).join(', ')}` : ''}`);
  return lines.join('\n');
}

/** The image an element shows, as a file when it is one of the project's. */
export async function image(project, { item, node }) {
  const it = resolveItem(project, item);
  if (it.kind === 'image') return { text: `${it.id}  taste/pages/${it.id}`, images: [itemPath(project, it.id)] };
  if (!node) throw new TasteError('Name the element that shows the image.');
  const r = await query(project, it.id, { kind: 'image', refs: [node] });
  if (r.error) throw new TasteError(r.error);
  if (r.kind === 'svg') return `An inline SVG:\n${r.markup}`;
  const url = new URL(r.src);
  const local = url.pathname.startsWith('/file/') ? itemPath(project, decodeURI(url.pathname.slice(6))) : (project.config.public || []).map((d) => path.join(path.resolve(project.root, d), decodeURI(url.pathname))).find(exists);
  const text = `${r.kind === 'img' ? `<img> ${r.natural?.join('x') || ''}` : 'background image'}  ${local ? path.relative(process.cwd(), local) : r.src}`;
  return local && /\.(png|jpe?g|webp|gif)$/i.test(local) ? { text, images: [local] } : text;
}
