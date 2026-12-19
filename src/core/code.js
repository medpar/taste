import { elementEnd } from './elements.js';
import { openDraft, tagAt } from './source.js';
import { TasteError } from './util.js';

/**
 * An element's code, read straight from the screen file. Drafts already use
 * the project's own classes and tokens, so the source is what goes back into
 * the codebase; `toJsx` converts an HTML draft's markup for a React project.
 */

/** The markup of the element whose opening tag starts at `at`, with the line it starts on. */
export function elementSource(project, id, { at, tag }) {
  const { src, jsx } = openDraft(project, id);
  const name = tagAt(src, at, tag);
  const end = elementEnd(src, at, name);
  const line = src.slice(0, at).split('\n').length;
  // Re-indent so the element's own first line sits at column 0.
  const indent = /[ \t]*$/.exec(src.slice(src.lastIndexOf('\n', at - 1) + 1, at))[0];
  const code = src.slice(at, end).split('\n').map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l)).join('\n');
  return { code, line, jsx };
}

const RENAME = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', maxlength: 'maxLength', colspan: 'colSpan', rowspan: 'rowSpan', autocomplete: 'autoComplete', autofocus: 'autoFocus', contenteditable: 'contentEditable', crossorigin: 'crossOrigin', srcset: 'srcSet', viewbox: 'viewBox', 'stroke-width': 'strokeWidth', 'stroke-linecap': 'strokeLinecap', 'stroke-linejoin': 'strokeLinejoin', 'fill-rule': 'fillRule', 'clip-rule': 'clipRule', 'stroke-dasharray': 'strokeDasharray', 'stop-color': 'stopColor' };
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
const camel = (k) => (k.startsWith('--') ? `'${k}'` : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));

function styleToObject(css) {
  const parts = [];
  for (const decl of css.split(/;(?![^(]*\))/)) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const k = decl.slice(0, i).trim().toLowerCase();
    const v = decl.slice(i + 1).trim();
    if (!k || !v) continue;
    // React adds px to plain numbers, but never to custom properties.
    const n = /^-?\d+(\.\d+)?px$/.test(v) && k !== 'line-height' && !k.startsWith('--') ? String(parseFloat(v)) : `'${v.replace(/'/g, "\\'")}'`;
    parts.push(`${camel(k)}: ${n}`);
  }
  return `{{ ${parts.join(', ')} }}`;
}

/** Converts HTML markup to JSX: attribute names, style objects, self-closing void tags, comments. */
export function toJsx(html) {
  let out = html.replace(/<!--([\s\S]*?)-->/g, (_, c) => `{/*${c}*/}`);
  out = out.replace(/<([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g, (m, tag, attrs, self) => {
    const list = [];
    attrs.replace(/([^\s=>/]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g, (_, name, quoted, d, s, bare) => {
      const value = d ?? s ?? bare;
      const key = name.toLowerCase();
      if (key === 'data-tl' || /^on[a-z]/.test(key)) return '';
      if (key === 'style') list.push(`style=${styleToObject(value || '')}`);
      else if (value == null) list.push(RENAME[key] || name);
      else list.push(`${RENAME[key] || name}="${value.replace(/"/g, '&quot;')}"`);
      return '';
    });
    const close = self || VOID.test(tag) ? ' />' : '>';
    return `<${tag}${list.length ? ' ' + list.join(' ') : ''}${close}`;
  });
  return out.replace(/<\/(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)>/gi, '');
}

/** A React module that renders the element, for porting a design into a codebase. */
export function exportModule({ code, jsx, name = 'Design' }) {
  const body = jsx ? code : toJsx(code);
  const comp = (name.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^[^A-Za-z]+/, '') || 'Design').replace(/^./, (c) => c.toUpperCase());
  if (!body.trim()) throw new TasteError('There is no markup to export.');
  return `export default function ${comp}() {\n  return (\n${body.split('\n').map((l) => '    ' + l).join('\n')}\n  );\n}\n`;
}
