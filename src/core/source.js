import fs from 'node:fs';
import { itemPath, kindOf, splitId } from './project.js';
import { setJsxStyle } from './jsxstyle.js';
import { TasteError, sha1, writeFile } from './util.js';

/**
 * Edits made on the canvas, written into the screen file. The frame knows the
 * offset of every element's opening tag (`data-tl="line:offset"`), so an edit
 * touches exactly that tag and nothing else in the file.
 */

/** The end of an opening tag that starts at `at`: the index of its `>`. Quotes and JSX braces are skipped. */
export function tagEnd(src, at) {
  let quote = 0;
  let depth = 0;
  for (let j = at + 1; j < src.length; j++) {
    const ch = src[j];
    if (quote) {
      if (ch === quote) quote = 0;
    } else if (ch === '"' || ch === "'" || (depth && ch === '`')) quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '>' && !depth) return j;
  }
  throw new TasteError('The element could not be found in the file.');
}

/** Where the content of the element at `at` starts and ends. Same-name nesting is counted. */
export function innerRange(src, at, tag, end) {
  if (src[end - 1] === '/') return null;
  const open = new RegExp(`<${tag}(?=[\\s/>])`, 'gi');
  const close = new RegExp(`</${tag}\\s*>`, 'gi');
  let depth = 1;
  let pos = end + 1;
  for (;;) {
    open.lastIndex = close.lastIndex = pos;
    const o = open.exec(src);
    const c = close.exec(src);
    if (!c) return null;
    if (o && o.index < c.index) {
      depth++;
      pos = o.index + 1;
      continue;
    }
    if (--depth === 0) return [end + 1, c.index];
    pos = c.index + 1;
  }
}

const escapeText = (s, jsx) => {
  const out = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return jsx ? out.replace(/[{}]/g, (b) => `{'${b}'}`) : out;
};

/** Reads `style="a: b; c: d"` into an ordered map. */
export function parseStyle(s) {
  const map = new Map();
  for (const part of (s || '').split(/;(?![^(]*\))/)) {
    const i = part.indexOf(':');
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
  }
  return map;
}

const writeStyle = (map) => [...map].map(([k, v]) => `${k}: ${v}`).join('; ');

/** Sets, replaces or removes one attribute in an opening tag. `value` null removes it. */
function setAttr(head, name, value) {
  const re = new RegExp(`(\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(head);
  const quoted = value == null ? '' : `${name}="${String(value).replace(/"/g, '&quot;')}"`;
  if (m) return value == null || value === '' ? head.slice(0, m.index) + head.slice(m.index + m[0].length) : head.slice(0, m.index) + m[1] + quoted + head.slice(m.index + m[0].length);
  if (value == null || value === '') return head;
  const close = head.endsWith('/') ? head.length - 1 : head.length;
  return `${head.slice(0, close).replace(/\s*$/, '')} ${quoted}${head.slice(close)}`;
}

export const attrOf = (head, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(head);
  return m ? (m[2] ?? m[3]).replace(/&quot;/g, '"') : null;
};

/** Reads a draft for an edit, after checking it is a draft and has not changed since the canvas read it. */
export function openDraft(project, id, version) {
  const kind = kindOf(splitId(id).file);
  if (kind !== 'html' && kind !== 'jsx') throw new TasteError('Only draft screens can be edited on the canvas. Fork a live screen to edit it.');
  const abs = itemPath(project, id);
  const src = fs.readFileSync(abs, 'utf8');
  if (version && version !== versionOf(src)) throw new TasteError('The screen changed while you were editing it. Try again.');
  return { abs, src, jsx: kind === 'jsx' };
}

/** Checks that an element's opening tag still starts at `at`, and returns its tag name. */
export function tagAt(src, at, name) {
  const tag = String(name || '').toLowerCase();
  if (!/^[a-z][\w:.-]*$/i.test(tag) || src.slice(at, at + tag.length + 1).toLowerCase() !== `<${tag}`) {
    throw new TasteError('The element moved in the file. Reload the screen and try again.');
  }
  return tag;
}

/**
 * Applies one edit to the element whose opening tag starts at `at`: its text
 * (or inner `html`), inline styles, classes, or other attributes (`attrs`,
 * where null removes one; `data-layer` is the layer name).
 * @param {{at: number, tag: string, text?: string, html?: string, style?: Record<string, string|null>, classes?: string, attrs?: Record<string, string|null>, version?: string}} edit
 * @returns {{previous: string, version: string}} the file as it was, for undo, and the new version
 */
export function editElement(project, id, edit) {
  const { abs, src, jsx } = openDraft(project, id, edit.version);
  const next = applyEdit(src, jsx, edit);
  if (next !== src) writeFile(abs, next);
  return { previous: src, version: versionOf(next) };
}

/**
 * Several edits to one screen, written as one change: styles set on every
 * element of a selection, or the left and top of elements being aligned.
 * They apply from the last tag in the file to the first, so each edit leaves
 * the offsets of the ones still to come where they were.
 */
export function editElements(project, id, { edits = [], version }) {
  const { abs, src, jsx } = openDraft(project, id, version);
  let next = src;
  for (const e of [...edits].sort((a, b) => (b.at | 0) - (a.at | 0))) next = applyEdit(next, jsx, e);
  if (next !== src) writeFile(abs, next);
  return { previous: src, version: versionOf(next) };
}

/** One edit (text, attributes, styles, classes) to the tag at `edit.at` of a source text: the new text. */
export function applyEdit(src, jsx, edit) {
  const at = edit.at | 0;
  const tag = tagAt(src, at, edit.tag);
  const end = tagEnd(src, at);
  let head = src.slice(at, end);
  let body = null;

  if (edit.text != null || edit.html != null) {
    const range = innerRange(src, at, tag, end);
    if (!range) throw new TasteError('This element has no content of its own to edit.');
    const inner = src.slice(range[0], range[1]);
    if (edit.html == null && (/<[a-zA-Z]/.test(inner) || (jsx && /[{}]/.test(inner)))) throw new TasteError('This text mixes in other elements; pass html to replace all of it, or edit it in the file.');
    const lead = /^\s*/.exec(inner)[0];
    const trail = /\s*$/.exec(inner)[0];
    // Rich text (spans, links, line breaks) goes in as markup; plain text is escaped.
    body = { range, text: lead + (edit.html != null ? String(edit.html).trim() : escapeText(String(edit.text), jsx)) + trail };
  }
  if (edit.attrs) {
    for (const [name, value] of Object.entries(edit.attrs)) {
      if (!/^[a-zA-Z_:][\w:.-]*$/.test(name)) continue;
      head = setAttr(head, name, value);
    }
  }
  if (edit.style && jsx) head = setJsxStyle(head, edit.style);
  else if (edit.style) {
    const map = parseStyle(attrOf(head, 'style'));
    for (const [k, v] of Object.entries(edit.style)) {
      const prop = k.trim().toLowerCase();
      if (!/^-{0,2}[a-z][\w-]*$/.test(prop)) continue;
      if (v == null || v === '') map.delete(prop);
      else map.set(prop, String(v).replace(/[;"<>]/g, ''));
    }
    head = setAttr(head, 'style', writeStyle(map));
  }
  if (edit.classes != null && jsx && /\sclassName\s*=\s*\{/.test(head)) throw new TasteError('These classes are computed in code; edit them in the file.');
  if (edit.classes != null) head = setAttr(head, jsx ? 'className' : 'class', String(edit.classes).replace(/\s+/g, ' ').trim());

  let next = src.slice(0, at) + head + src.slice(end);
  if (body) {
    const shift = head.length - (end - at);
    next = next.slice(0, body.range[0] + shift) + body.text + next.slice(body.range[1] + shift);
  }
  return next;
}

export const versionOf = (src) => sha1(src).slice(0, 12);

/** Puts a screen or note back the way it was (undo), unless it changed since. */
export function restoreFile(project, id, { content, expect }) {
  const kind = kindOf(splitId(id).file);
  if (!['html', 'jsx', 'note'].includes(kind)) throw new TasteError('Only screens and notes can be restored.');
  const abs = itemPath(project, id);
  const now = fs.readFileSync(abs, 'utf8');
  if (expect && versionOf(now) !== expect) throw new TasteError('The file changed since; nothing was undone.');
  writeFile(abs, content);
  return { version: versionOf(content), previous: now };
}
