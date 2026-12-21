import { TasteError, writeFile } from './util.js';
import { applyEdit, innerRange, openDraft, tagAt, tagEnd, versionOf } from './source.js';
import { toJsx } from './code.js';

/**
 * Structural edits made on the canvas: delete, duplicate, insert and reorder
 * elements of a draft screen. Like the text and style edits in source.js,
 * each one finds the element by the offset of its opening tag and touches
 * only that stretch of the file, keeping the file's own indentation.
 */

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

/** Where the element whose opening tag starts at `at` ends: after its closing tag, or its opening tag when it has none. */
export function elementEnd(src, at, tag) {
  const end = tagEnd(src, at);
  if (src[end - 1] === '/' || VOID.test(tag)) return end + 1;
  const inner = innerRange(src, at, tag, end);
  if (!inner) throw new TasteError('The element has no closing tag in the file.');
  return src.indexOf('>', inner[1]) + 1;
}

const lineStart = (src, i) => src.lastIndexOf('\n', i - 1) + 1;
function indentAt(src, i) {
  const ls = lineStart(src, i);
  let j = ls;
  while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
  return src.slice(ls, j);
}
/** True when only spaces sit between the start of the line and `i`, so the element owns its line. */
function ownsLine(src, i) {
  for (let j = lineStart(src, i); j < i; j++) if (src[j] !== ' ' && src[j] !== '\t') return false;
  return true;
}
/** Length of trailing whitespace and line break after `end`, or -1 when another token sits on the same line. */
function trailingLineLen(src, end) {
  let j = end;
  while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
  if (j === src.length) return j - end;
  if (src[j] === '\r') j++;
  if (src[j] === '\n') return j + 1 - end;
  return -1;
}

function write(abs, src, next, at, tag) {
  writeFile(abs, next);
  return { previous: src, version: versionOf(next), at, tag };
}

/** Removes an element and the line it stood on, when it had the line to itself. */
export function removeElement(project, id, { at, tag: name, version }) {
  const { abs, src } = openDraft(project, id, version);
  const tag = tagAt(src, at, name);
  let start = at;
  let end = elementEnd(src, at, tag);
  const trail = ownsLine(src, at) ? trailingLineLen(src, end) : -1;
  if (trail >= 0) {
    start = lineStart(src, at);
    end += trail;
  }
  return write(abs, src, src.slice(0, start) + src.slice(end), null, null);
}

/** Removes several elements at once, from the last in the file to the first. */
export function removeElements(project, id, { from = [], version }) {
  const { abs, src } = openDraft(project, id, version);
  const spans = from.map((f) => span(src, f.at, tagAt(src, f.at, f.tag))).sort((a, b) => b.start - a.start);
  let next = src;
  let floor = Infinity;
  for (const s of spans) {
    if (s.end > floor) continue; // inside one already removed
    next = next.slice(0, s.start) + next.slice(s.end);
    floor = s.start;
  }
  return write(abs, src, next, null, null);
}

/** Puts a copy right after the element. Returns where the copy starts. */
export function duplicateElement(project, id, { at, tag: name, version }) {
  const { abs, src } = openDraft(project, id, version);
  const tag = tagAt(src, at, name);
  const end = elementEnd(src, at, tag);
  const sep = ownsLine(src, at) ? `\n${indentAt(src, at)}` : ' ';
  const copy = src.slice(at, end);
  return write(abs, src, src.slice(0, end) + sep + copy + src.slice(end), end + sep.length, tag);
}

/**
 * Puts a copy right after each of several elements, each with styles of its
 * own if it brings some. Returns where each copy starts, in the file's order.
 */
export function duplicateElements(project, id, { from = [], version }) {
  const { abs, src, jsx } = openDraft(project, id, version);
  const list = from.map((f) => ({ at: f.at, tag: tagAt(src, f.at, f.tag), style: f.style })).sort((a, b) => a.at - b.at);
  let next = src;
  let grown = 0;
  let floor = -1;
  const ats = [];
  for (const { at, tag, style } of list) {
    const end = elementEnd(src, at, tag);
    if (at < floor) continue; // inside one already copied
    floor = end;
    const sep = ownsLine(src, at) ? `\n${indentAt(src, at)}` : ' ';
    const markup = src.slice(at, end);
    const copy = sep + (style ? applyEdit(markup, jsx, { at: 0, tag, style }) : markup);
    const pos = end + grown;
    next = next.slice(0, pos) + copy + next.slice(pos);
    ats.push(pos + sep.length);
    grown += copy.length;
  }
  return { ...write(abs, src, next, ats[0] ?? null, null), ats };
}

/**
 * Inserts markup inside the element at `at` (as its last child), or before or
 * after it, in `src`. Returns the new source and where the markup starts.
 */
function insertMarkup(src, at, tag, raw, where = 'inside', from = '') {
  const end = elementEnd(src, at, tag);
  const open = tagEnd(src, at);
  if (where === 'inside' && (src[open - 1] === '/' || VOID.test(tag))) where = 'after';
  if (where === 'before' || where === 'after') {
    const indent = indentAt(src, at);
    const markup = reindent(raw, from, indent);
    const pos = where === 'before' ? at : end;
    const own = ownsLine(src, at);
    const text = where === 'before' ? markup + (own ? `\n${indent}` : ' ') : (own ? `\n${indent}` : ' ') + markup;
    const offset = where === 'before' ? 0 : text.length - markup.length;
    return { next: src.slice(0, pos) + text + src.slice(pos), pos: pos + offset };
  }
  // Inside: before the closing tag, one step deeper than the element.
  const close = src.lastIndexOf('</', end - 1);
  const childIndent = indentAt(src, at) + '  ';
  const markup = reindent(raw, from, childIndent);
  const closeOwnsLine = ownsLine(src, close);
  const pos = closeOwnsLine ? lineStart(src, close) : close;
  const text = closeOwnsLine ? `${childIndent}${markup}\n` : `\n${childIndent}${markup}\n${indentAt(src, at)}`;
  const offset = closeOwnsLine ? childIndent.length : childIndent.length + 1;
  return { next: src.slice(0, pos) + text + src.slice(pos), pos: pos + offset };
}

/** Markup written on the canvas is HTML; a JSX screen gets it as JSX, with style objects and className. */
const forScreen = (markup, jsx) => (jsx && /\sstyle\s*=\s*["']|\sclass\s*=/.test(markup) ? toJsx(markup) : markup);

/** Moves the lines after the first from one indentation to another, so pasted or moved markup lines up. */
function reindent(markup, from, to) {
  const lines = markup.split('\n');
  return lines.map((l, i) => (i === 0 || !l.trim() ? l : to + (l.startsWith(from) ? l.slice(from.length) : l.trimStart()))).join('\n');
}

/** The stretch an element occupies, widened to its whole line when it has the line to itself. */
function span(src, at, tag) {
  let start = at;
  let end = elementEnd(src, at, tag);
  const markupEnd = end;
  const trail = ownsLine(src, at) ? trailingLineLen(src, end) : -1;
  if (trail >= 0) {
    start = lineStart(src, at);
    end += trail;
  }
  return { start, end, markup: src.slice(at, markupEnd) };
}

/**
 * Inserts markup inside the element (as its last child), or before or after it.
 * Returns where the new markup starts, so the canvas can select it.
 */
export function insertElement(project, id, { at, tag: name, version, html, where = 'inside' }) {
  const { abs, src, jsx } = openDraft(project, id, version);
  const markup = forScreen(String(html || '').trim(), jsx);
  if (!/^<[a-zA-Z]/.test(markup)) throw new TasteError('Only an element can be inserted.');
  const newTag = /^<([a-zA-Z][\w:.-]*)/.exec(markup)[1];
  const r = insertMarkup(src, at, tagAt(src, at, name), markup, where, '');
  return write(abs, src, r.next, r.pos, newTag);
}

/** Adds markup at the end of an HTML fragment, or before </body> in a full document: the screen's top level. A JSX screen has one root, so new markup goes inside it instead. */
export function appendToScreen(project, id, { html, version }) {
  const { abs, src } = openDraft(project, id, version);
  const markup = String(html || '').trim();
  if (!/^<[a-zA-Z]/.test(markup)) throw new TasteError('Only an element can be inserted.');
  const body = src.search(/<\/body\s*>/i);
  const pos = body >= 0 ? body : src.replace(/\s*$/, '').length;
  const text = (src.slice(0, pos).endsWith('\n') ? '' : '\n') + markup + '\n';
  return write(abs, src, src.slice(0, pos) + text + src.slice(pos), pos + text.indexOf('<'), /^<([a-zA-Z][\w:.-]*)/.exec(markup)[1]);
}

/**
 * Moves elements, in document order, before or after another one, or inside
 * it as its last children. The markup moves as it is, re-indented to its new
 * place. `from` lists the elements to move: `[{at, tag}]`. With `copy` they
 * stay where they are and copies go there.
 */
export function moveElements(project, id, { from, to, where = 'after', version, copy = false }) {
  const { abs, src, jsx } = openDraft(project, id, version);
  const destTag = tagAt(src, to.at, to.tag);
  // An element may come with styles for its new place (absolute ones keep their spot inside a positioned frame).
  const spans = from
    .map((f) => {
      const sp = { ...span(src, f.at, tagAt(src, f.at, f.tag)), at: f.at };
      return f.style ? { ...sp, moved: applyEdit(sp.markup, jsx, { at: 0, tag: f.tag, style: f.style }) } : sp;
    })
    .sort((a, b) => a.start - b.start);
  if (!copy) for (const s of spans) if (to.at >= s.at && to.at < s.end) throw new TasteError('An element cannot move inside itself.');
  let rest = src;
  let dest = to.at;
  for (const s of copy ? [] : [...spans].reverse()) {
    rest = rest.slice(0, s.start) + rest.slice(s.end);
    if (dest >= s.end) dest -= s.end - s.start;
  }
  const indent = indentAt(src, spans[0].at);
  // Each element's lines are made relative to its own indentation before they are joined.
  const markup = spans.map((s) => reindent(s.moved ?? s.markup, indentAt(src, s.at), indent)).join(`\n${indent}`);
  const r = insertMarkup(rest, dest, destTag, markup, where, indent);
  return write(abs, src, r.next, r.pos, /^<([a-zA-Z][\w:.-]*)/.exec(markup)[1]);
}

/** Puts new markup in place of an element. */
export function replaceElement(project, id, { at, tag: name, html, version }) {
  const { abs, src, jsx } = openDraft(project, id, version);
  const markup = forScreen(String(html || '').trim(), jsx);
  if (!/^<[a-zA-Z<]/.test(markup)) throw new TasteError('Only elements can replace an element.');
  const tag = tagAt(src, at, name);
  const end = elementEnd(src, at, tag);
  const text = reindent(markup, '', indentAt(src, at));
  return write(abs, src, src.slice(0, at) + text + src.slice(end), at, /^<([a-zA-Z][\w:.-]*)/.exec(markup)?.[1] || null);
}

/** Swaps two sibling elements, which is how an element moves earlier or later among its siblings. */
export function swapElements(project, id, { at, tag: name, with: other, version }) {
  const { abs, src } = openDraft(project, id, version);
  const a = { at, tag: tagAt(src, at, name) };
  const b = { at: other?.at | 0, tag: tagAt(src, other?.at | 0, other?.tag) };
  a.end = elementEnd(src, a.at, a.tag);
  b.end = elementEnd(src, b.at, b.tag);
  const [first, second] = a.at < b.at ? [a, b] : [b, a];
  if (first.end > second.at) throw new TasteError('Only sibling elements can trade places.');
  const between = src.slice(first.end, second.at);
  const next = src.slice(0, first.at) + src.slice(second.at, second.end) + between + src.slice(first.at, first.end) + src.slice(second.end);
  // The moved element now starts where `second` started, shifted by the size difference.
  const moved = a === first ? first.at + (second.end - second.at) + between.length : first.at;
  return write(abs, src, next, moved, a.tag);
}

/**
 * Wraps sibling elements in a new frame where the first of them stood: the
 * canvas's Group (⌥⌘G). `html` is the frame's opening tag. Returns where the
 * frame starts.
 */
export function wrapElements(project, id, { from, html = '<div data-layer="Frame">', version }) {
  const { abs, src, jsx } = openDraft(project, id, version);
  if (!from?.length) throw new TasteError('Pick the elements to group.');
  // An element may come with styles for its new place (absolute ones keep their spot inside a positioned frame).
  const spans = from
    .map((f) => {
      const sp = { ...span(src, f.at, tagAt(src, f.at, f.tag)), at: f.at };
      return f.style ? { ...sp, moved: applyEdit(sp.markup, jsx, { at: 0, tag: f.tag, style: f.style }) } : sp;
    })
    .sort((a, b) => a.start - b.start);
  for (let k = 1; k < spans.length; k++) if (spans[k].start < spans[k - 1].end) throw new TasteError('Only elements side by side can be grouped, not one inside another.');
  const open = forScreen(String(html).trim(), jsx).replace(/\s*\/?>$/, '>');
  const tag = /^<([a-zA-Z][\w:.-]*)/.exec(open)?.[1];
  if (!tag) throw new TasteError('The frame needs an opening tag.');
  const first = spans[0];
  const indent = indentAt(src, first.at);
  const inner = spans.map((s) => reindent(s.moved ?? s.markup, indentAt(src, s.at), indent + '  ')).join(`\n${indent}  `);
  const frame = `${open}\n${indent}  ${inner}\n${indent}</${tag}>`;
  let next = src;
  for (const s of spans.slice(1).reverse()) next = next.slice(0, s.start) + next.slice(s.end);
  // The later elements went after the first one, so the first still starts and ends where it did.
  next = next.slice(0, first.at) + frame + next.slice(first.at + first.markup.length);
  return write(abs, src, next, first.at, tag);
}

/** Puts an element's children where it was and removes it: Ungroup (⇧⌘G). Returns where the first child starts. */
export function unwrapElement(project, id, { at, tag: name, version }) {
  const { abs, src } = openDraft(project, id, version);
  const tag = tagAt(src, at, name);
  const end = tagEnd(src, at);
  const range = innerRange(src, at, tag, end);
  if (!range || !/<[a-zA-Z]/.test(src.slice(range[0], range[1]))) throw new TasteError('This element has no elements inside it to keep.');
  const outer = elementEnd(src, at, tag);
  const inner = src.slice(range[0], range[1]).replace(/^\s*\n/, '').replace(/\s*$/, '');
  const childIndent = /^[ \t]*/.exec(inner)[0];
  const markup = reindent(inner.trimStart(), childIndent, indentAt(src, at));
  return write(abs, src, src.slice(0, at) + markup + src.slice(outer), at, /^<([a-zA-Z][\w:.-]*)/.exec(markup)?.[1] || null);
}
