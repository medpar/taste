import { TasteError, writeFile } from './util.js';
import { innerRange, openDraft, tagAt, tagEnd, versionOf } from './source.js';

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
const indentAt = (src, i) => /^[ \t]*/.exec(src.slice(lineStart(src, i)))[0];
/** True when only spaces sit between the start of the line and `i`, so the element owns its line. */
const ownsLine = (src, i) => /^[ \t]*$/.test(src.slice(lineStart(src, i), i));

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
  if (ownsLine(src, at) && /^[ \t]*(\r?\n|$)/.test(src.slice(end))) {
    start = lineStart(src, at);
    end += /^[ \t]*\r?\n?/.exec(src.slice(end))[0].length;
  }
  return write(abs, src, src.slice(0, start) + src.slice(end), null, null);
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
 * Inserts markup inside the element (as its last child), or before or after it.
 * Returns where the new markup starts, so the canvas can select it.
 */
export function insertElement(project, id, { at, tag: name, version, html, where = 'inside' }) {
  const { abs, src } = openDraft(project, id, version);
  const markup = String(html || '').trim();
  if (!/^<[a-zA-Z]/.test(markup)) throw new TasteError('Only an element can be inserted.');
  const newTag = /^<([a-zA-Z][\w:.-]*)/.exec(markup)[1];
  const tag = tagAt(src, at, name);
  const end = elementEnd(src, at, tag);
  const open = tagEnd(src, at);
  if (where === 'inside' && (src[open - 1] === '/' || VOID.test(tag))) where = 'after';

  let pos;
  let text;
  if (where === 'before' || where === 'after') {
    const indent = indentAt(src, at);
    pos = where === 'before' ? at : end;
    const own = ownsLine(src, at);
    text = where === 'before' ? markup + (own ? `\n${indent}` : ' ') : (own ? `\n${indent}` : ' ') + markup;
    const offset = where === 'before' ? 0 : text.length - markup.length;
    return write(abs, src, src.slice(0, pos) + text + src.slice(pos), pos + offset, newTag);
  }
  // Inside: before the closing tag, one step deeper than the element.
  const close = src.lastIndexOf('</', end - 1);
  const childIndent = indentAt(src, at) + '  ';
  const closeOwnsLine = ownsLine(src, close);
  pos = closeOwnsLine ? lineStart(src, close) : close;
  text = closeOwnsLine ? `${childIndent}${markup}\n` : `\n${childIndent}${markup}\n${indentAt(src, at)}`;
  const offset = closeOwnsLine ? childIndent.length : childIndent.length + 1;
  return write(abs, src, src.slice(0, pos) + text + src.slice(pos), pos + offset, newTag);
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
