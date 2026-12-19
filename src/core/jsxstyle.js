import { TasteError } from './util.js';

/**
 * Inline styles of JSX drafts: `style={{ display: 'flex', gap: 12 }}`. Only
 * the properties being changed are rewritten; every other entry keeps its
 * source text, so values computed in code survive an edit.
 */

const kebab = (k) => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()));
const camel = (k) => (k.startsWith('--') ? k : k.toLowerCase().replace(/-([a-z])/g, (_, c) => c.toUpperCase()));

/** Splits at top-level commas, skipping strings and brackets. */
function splitTop(s) {
  const out = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && !depth) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

/** Where the object of `style={{ … }}` sits in an opening tag: [start of `{ …`, end after `}`], or null. */
export function styleObjectRange(head) {
  const m = /\sstyle\s*=\s*\{\s*\{/.exec(head);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0;
  let quote = '';
  for (let i = open; i < head.length; i++) {
    const ch = head[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return [open, i + 1];
  }
  throw new TasteError('The style object of this element could not be read.');
}

/** Reads a style object literal into an ordered map of kebab-case name to source text. */
export function parseStyleObject(text) {
  const body = text.trim().replace(/^\{/, '').replace(/\}$/, '');
  const map = new Map();
  let spread = 0;
  for (const part of splitTop(body)) {
    if (part.startsWith('...')) {
      map.set(`...${spread++}`, part);
      continue;
    }
    const m = /^(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*:\s*([\s\S]+)$/.exec(part);
    if (!m) throw new TasteError('This style object uses code Taste cannot rewrite; edit it in the file.');
    map.set(kebab(m[1] ?? m[2] ?? m[3]), m[4].trim());
  }
  return map;
}

/** Turns a value from the design panel into JSX source: numbers for plain pixels, strings for the rest. */
function literal(prop, value) {
  const v = String(value).trim();
  if (/^-?\d+(\.\d+)?px$/.test(v) && !/line-height/.test(prop) && !prop.startsWith('--')) return String(parseFloat(v));
  if (/^-?\d+(\.\d+)?$/.test(v) && /^(opacity|font-weight|flex-grow|flex-shrink|z-index|line-height|order)$/.test(prop)) return v;
  return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Reads a style object source value back as CSS text, when it is a literal. */
export function cssValue(prop, src) {
  const s = String(src).trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return /^(opacity|font-weight|flex-grow|flex-shrink|z-index|line-height|order)$/.test(prop) ? s : `${s}px`;
  const m = /^(['"`])([\s\S]*)\1$/.exec(s);
  return m ? m[2] : null;
}

export function writeStyleObject(map) {
  const parts = [...map].map(([k, v]) => (k.startsWith('...') ? v : `${/^[a-zA-Z][\w]*$/.test(camel(k)) ? camel(k) : `'${k}'`}: ${v}`));
  return parts.length ? `{ ${parts.join(', ')} }` : '{}';
}

/** Applies a style patch (kebab or camel names; null removes) to a JSX opening tag. */
export function setJsxStyle(head, patch) {
  const range = styleObjectRange(head);
  const map = range ? parseStyleObject(head.slice(range[0], range[1])) : new Map();
  for (const [k, v] of Object.entries(patch)) {
    const prop = kebab(k.trim());
    if (!/^-{0,2}[a-z][\w-]*$/.test(prop)) continue;
    if (v == null || v === '') map.delete(prop);
    else map.set(prop, literal(prop, String(v).replace(/[;"<>]/g, '')));
  }
  const obj = writeStyleObject(map);
  if (range) {
    if (!map.size) return head.slice(0, /\sstyle\s*=/.exec(head).index) + head.slice(head.indexOf('}', range[1]) + 1);
    return head.slice(0, range[0]) + obj + head.slice(range[1]);
  }
  if (!map.size) return head;
  const close = head.endsWith('/') ? head.length - 1 : head.length;
  return `${head.slice(0, close).replace(/\s*$/, '')} style={${obj}}${head.slice(close)}`;
}
