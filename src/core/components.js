import fs from 'node:fs';
import path from 'node:path';
import { pagesDir } from './project.js';
import { openDraft, tagEnd, versionOf } from './source.js';
import { TasteError, exists, readJSON, writeFile, writeJSON } from './util.js';

/**
 * The component kit: React components in taste/kit/ that JSX screens import
 * (`import Button from '@kit/Button'`). A component's link to the code it
 * mirrors in the codebase lives in taste/kit/links.json.
 */

export const kitDir = (project) => path.join(project.root, 'kit');
const linksFile = (project) => path.join(kitDir(project), 'links.json');
const NAME = /^[A-Z][A-Za-z0-9]*$/;

function fileOf(project, name) {
  if (!NAME.test(name || '')) throw new TasteError(`"${name}" is not a component name. Use PascalCase, like Button.`);
  for (const ext of ['.tsx', '.jsx']) {
    const f = path.join(kitDir(project), name + ext);
    if (exists(f)) return f;
  }
  return null;
}

/** The parameter list of the default export: what props it takes, with their types and defaults. */
export function propsOf(src) {
  const m = /export\s+default\s+function\s+\w*\s*\(/.exec(src);
  if (!m) return '';
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  for (; i < src.length && depth; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') depth--;
  }
  return src.slice(start, i - 1).trim();
}

const screenTagCache = new Map(); // abs -> {ino, mtimeMs, size, counts: Map<name, number>}
const kitMetaCache = new Map(); // abs -> {ino, mtimeMs, size, about, props}
const linksCache = new Map(); // abs -> {ino, mtimeMs, size, value}
const TAG_RE = /<([A-Z][A-Za-z0-9]*)(?=[\s/>])/g;

function statOf(abs) {
  try {
    return fs.statSync(abs);
  } catch {
    return null;
  }
}

function readLinksCached(project) {
  const abs = linksFile(project);
  const st = statOf(abs);
  if (!st?.isFile()) {
    linksCache.delete(abs);
    return {};
  }
  const hit = linksCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value;
  const value = readJSON(abs, {}) || {};
  if (linksCache.size >= 200) linksCache.delete(linksCache.keys().next().value);
  linksCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, value });
  return value;
}

function tagCountsIn(abs) {
  const st = statOf(abs);
  if (!st?.isFile()) return null;
  const hit = screenTagCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.counts;
  const src = fs.readFileSync(abs, 'utf8');
  const counts = new Map();
  TAG_RE.lastIndex = 0;
  for (let m; (m = TAG_RE.exec(src)); ) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  if (screenTagCache.size >= 4000) screenTagCache.delete(screenTagCache.keys().next().value);
  screenTagCache.set(abs, { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, counts });
  return counts;
}

/** Counts every PascalCase component use across all JSX/TSX screens in one pass. */
function allUses(project, pages = null) {
  const byName = new Map();
  const add = (id, abs) => {
    const counts = tagCountsIn(abs);
    if (!counts) return;
    for (const [name, count] of counts) {
      let list = byName.get(name);
      if (!list) byName.set(name, (list = []));
      list.push({ item: id, count });
    }
  };
  if (Array.isArray(pages)) {
    for (const p of pages) for (const it of p.items) if (it.kind === 'jsx') add(it.id, path.join(project.repo, it.path));
    return byName;
  }
  const root = pagesDir(project);
  let dirs;
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return byName;
  }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const dir = path.join(root, d.name);
    for (const f of fs.readdirSync(dir)) {
      if (!/\.[jt]sx$/.test(f)) continue;
      add(`${d.name}/${f}`, path.join(dir, f));
    }
  }
  return byName;
}

/** Every screen that uses a component, with how many times. */
function usesOf(project, name) {
  return allUses(project).get(name) || [];
}

function kitMeta(abs) {
  const st = statOf(abs);
  if (!st?.isFile()) return { about: '', props: '' };
  const hit = kitMetaCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  const src = fs.readFileSync(abs, 'utf8');
  const note = /^\s*\/\/\s*(.+)$/m.exec(src.split(/export\s+default/)[0] || '');
  const meta = { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, about: note ? note[1].trim() : '', props: propsOf(src) };
  if (kitMetaCache.size >= 1000) kitMetaCache.delete(kitMetaCache.keys().next().value);
  kitMetaCache.set(abs, meta);
  return meta;
}

export function listComponents(project, pages = null) {
  const dir = kitDir(project);
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const files = entries.filter((f) => /^[A-Z]\w*\.[jt]sx$/.test(f)).sort();
  if (!files.length) return [];
  const links = readLinksCached(project);
  const uses = allUses(project, pages);
  return files.map((f) => {
    const name = f.replace(/\.[jt]sx$/, '');
    const meta = kitMeta(path.join(dir, f));
    return { name, file: `kit/${f}`, about: meta.about, props: meta.props, link: links[name] || null, uses: uses.get(name) || [] };
  });
}

export function readComponent(project, name) {
  const file = fileOf(project, name);
  if (!file) throw new TasteError(`No component "${name}" in taste/kit/.`);
  const links = readLinksCached(project);
  return { name, file: path.relative(project.root, file), code: fs.readFileSync(file, 'utf8'), link: links[name] || null, uses: usesOf(project, name) };
}

/** Creates or replaces a component. The module needs one default-exported function component. */
export function writeComponent(project, { name, code }) {
  if (!/export\s+default\s+function/.test(code || '')) throw new TasteError('A component module needs `export default function Name(props) { … }`.');
  const declared = /export\s+default\s+function\s+([A-Z]\w*)/.exec(code)?.[1];
  const comp = name || declared;
  const file = fileOf(project, comp) || path.join(kitDir(project), `${comp}.tsx`);
  const existed = exists(file);
  writeFile(file, code.replace(/\s*$/, '\n'));
  return { name: comp, file: path.relative(project.root, file), created: !existed };
}

/** Records where a component lives in the codebase; null removes the link. */
export function linkComponent(project, name, link) {
  if (!fileOf(project, name)) throw new TasteError(`No component "${name}" in taste/kit/.`);
  const links = readJSON(linksFile(project), {}) || {};
  if (link == null) delete links[name];
  else {
    if (!link.exportName) throw new TasteError('A link needs exportName ("default" for a default export).');
    if (!link.filePath && !link.importSource) throw new TasteError('A link needs filePath, importSource, or both.');
    links[name] = Object.fromEntries(Object.entries(link).filter(([, v]) => v != null && v !== ''));
  }
  writeJSON(linksFile(project), links);
  linksCache.delete(linksFile(project));
  return links[name] || null;
}

/** Turns a prop value into JSX attribute source. */
function propSource(value) {
  if (value === true) return '';
  if (typeof value === 'string' && !/["{}]/.test(value)) return `="${value}"`;
  return `={${JSON.stringify(value)}}`;
}

/** Sets or removes one attribute of a JSX opening tag, whether its value is quoted or an expression. */
function setProp(head, name, value) {
  const re = new RegExp(`\\s${name}(?=[\\s=/>])`);
  const m = re.exec(head);
  if (m) {
    let end = m.index + m[0].length;
    const rest = head.slice(end);
    const eq = /^\s*=\s*/.exec(rest);
    if (eq) {
      end += eq[0].length;
      const ch = head[end];
      if (ch === '"' || ch === "'") end = head.indexOf(ch, end + 1) + 1;
      else if (ch === '{') {
        let depth = 0;
        for (; end < head.length; end++) {
          if (head[end] === '{') depth++;
          else if (head[end] === '}' && --depth === 0) break;
        }
        end++;
      }
    }
    return value === undefined ? head.slice(0, m.index) + head.slice(end) : head.slice(0, m.index) + ` ${name}${propSource(value)}` + head.slice(end);
  }
  if (value === undefined) return head;
  const close = head.endsWith('/') ? head.length - 1 : head.length;
  return `${head.slice(0, close).replace(/\s*$/, '')} ${name}${propSource(value)}${head.slice(close).startsWith('/') ? ' ' : ''}${head.slice(close)}`;
}

/**
 * Changes the props of component instances in a JSX screen. An instance is
 * found by component name and the line its tag starts on, or by its order
 * among that component's instances (`index`, from 0). Without either, every
 * instance changes.
 */
export function updateProps(project, id, { component, line, index, props = {}, resetProps = [] }) {
  const { abs, src, jsx } = openDraft(project, id);
  if (!jsx) throw new TasteError('Component instances live in JSX screens.');
  if (!NAME.test(component || '')) throw new TasteError('Name the component, such as Button.');
  const re = new RegExp(`<${component}(?=[\\s/>])`, 'g');
  const hits = [];
  for (let m; (m = re.exec(src)); ) hits.push(m.index);
  // Count newlines in one linear scan across hits (they are already sorted ascending).
  const hitLines = new Array(hits.length);
  let pos = 0;
  let ln = 1;
  for (let i = 0; i < hits.length; i++) {
    const at = hits[i];
    for (let j = src.indexOf('\n', pos); j >= 0 && j < at; j = src.indexOf('\n', j + 1)) ln++;
    pos = at;
    hitLines[i] = ln;
  }
  const chosen = [];
  const chosenLines = [];
  for (let i = 0; i < hits.length; i++) {
    if (line != null ? hitLines[i] === +line : index != null ? i === +index : true) {
      chosen.push(hits[i]);
      chosenLines.push(hitLines[i]);
    }
  }
  if (!chosen.length) throw new TasteError(`No <${component}> ${line != null ? `on line ${line}` : index != null ? `number ${index}` : ''} in ${id}.`);
  let next = src;
  for (let i = chosen.length - 1; i >= 0; i--) {
    const at = chosen[i];
    const end = tagEnd(next, at);
    let head = next.slice(at, end);
    for (const [k, v] of Object.entries(props)) if (/^[A-Za-z_$][\w$-]*$/.test(k)) head = setProp(head, k, v === null ? null : v);
    for (const k of resetProps) head = setProp(head, k, undefined);
    next = next.slice(0, at) + head + next.slice(end);
  }
  writeFile(abs, next);
  return { previous: src, version: versionOf(next), changed: chosen.length, lines: chosenLines };
}
