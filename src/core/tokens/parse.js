import { isColor, toHex } from './color.js';

/**
 * A token in memory:
 *   { name: '--p-chrome', type: 'color', value: '#f3f3f1', description?, scope?, scopes? }
 * `value` is the value in the base scope (`scope`, ':root' when absent).
 * `scopes` holds the other places the same name is defined, such as a dark theme.
 */

export function inferType(name, value) {
  const v = String(value).trim();
  const n = name.toLowerCase();
  if (/shadow|elevation/.test(n) && /\d/.test(v)) return 'shadow';
  if (isColor(v)) return 'color';
  if (/^cubic-bezier\(|^steps\(|^(ease|linear|ease-in|ease-out|ease-in-out)$/.test(v)) return 'easing';
  if (/^-?[\d.]+m?s$/.test(v)) return 'duration';
  if (/font|family/.test(n) && !/^-?[\d.]/.test(v) && !/weight|size|feature/.test(n)) return 'fontFamily';
  if (/weight/.test(n) && /^\d{3}$|^(normal|bold|medium|semibold)$/.test(v)) return 'fontWeight';
  if (/^-?[\d.]+(px|rem|em|%|vh|vw|ch)$/.test(v) || /^(calc|clamp|min|max)\(/.test(v)) return 'dimension';
  if (/^-?[\d.]+$/.test(v)) return 'number';
  if (/^var\(/.test(v)) {
    if (/color|bg|background|foreground|border|text|ring|fill|stroke|surface|accent|primary|muted/.test(n)) return 'color';
    if (/radius|space|spacing|size|gap|width|height/.test(n)) return 'dimension';
  }
  return 'other';
}

/** A finer bucket than the type, used to group tokens in the panel and in exports. */
export function groupOf(token) {
  const n = token.name.toLowerCase();
  if (token.type === 'color') return 'color';
  if (token.type === 'shadow') return 'shadow';
  if (token.type === 'duration' || token.type === 'easing' || /motion|ease|duration|transition/.test(n)) return 'motion';
  if (token.type === 'fontFamily' || token.type === 'fontWeight' || /font|text|leading|tracking|line-height|letter/.test(n)) return 'type';
  if (/radius|rounded|corner/.test(n)) return 'radius';
  if (token.type === 'dimension' || token.type === 'number') return 'space';
  return 'other';
}

export const GROUPS = ['color', 'type', 'space', 'radius', 'shadow', 'motion', 'other'];

function scopeOf(stack) {
  const at = [];
  const sel = [];
  for (const s of stack) {
    if (/^@theme\b/.test(s)) continue;
    if (/^@(layer|supports|scope)\b/.test(s)) continue;
    if (s.startsWith('@')) at.push(s.replace(/\s+/g, ' '));
    else sel.push(s.replace(/\s+/g, ' '));
  }
  const selector = sel.join(' ') || ':root';
  return at.length ? `${at.join(' and ')} | ${selector}` : selector;
}

/** Collects every custom property in a stylesheet, with the selector it lives under. */
export function parseCss(css) {
  const found = [];
  const stack = [];
  let buf = '';
  let depth = 0;
  let last = null;
  const flush = (end) => {
    const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(buf);
    buf = '';
    if (!m || !stack.length || /^@(keyframes|font-face)/.test(stack[0])) return;
    last = { token: { name: m[1], value: m[2].replace(/\s+/g, ' '), scope: scopeOf(stack) }, end };
    found.push(last.token);
  };
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') {
      const e = css.indexOf('*/', i + 2);
      const end = e < 0 ? css.length : e;
      const text = css.slice(i + 2, end).replace(/\s+/g, ' ').trim();
      if (last && !css.slice(last.end, i).includes('\n') && text) last.token.description = text;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const e = css.indexOf(ch, i + 1);
      const end = e < 0 ? css.length : e;
      buf += css.slice(i, end + 1);
      i = end;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && ch === '{') {
      stack.push(buf.trim());
      buf = '';
    } else if (depth === 0 && ch === '}') {
      flush(i);
      stack.pop();
    } else if (depth === 0 && ch === ';') flush(i + 1);
    else buf += ch;
  }
  return merge([], found);
}

/** Folds a list of `{name, value, scope}` into tokens, the first scope seen being the base. */
export function merge(tokens, incoming) {
  const byName = new Map(tokens.map((t) => [t.name, t]));
  for (const t of incoming) {
    const name = t.name.startsWith('--') ? t.name : '--' + t.name;
    const scope = t.scope || ':root';
    const cur = byName.get(name);
    if (!cur) {
      const next = { name, type: t.type && t.type !== 'other' ? t.type : inferType(name, t.value), value: String(t.value) };
      if (t.description) next.description = t.description;
      if (scope !== ':root') next.scope = scope;
      if (t.scopes) next.scopes = { ...t.scopes };
      byName.set(name, next);
      continue;
    }
    if (scope === (cur.scope || ':root')) cur.value = String(t.value);
    else (cur.scopes ??= {})[scope] = String(t.value);
    if (t.description && !cur.description) cur.description = t.description;
    if (t.scopes) cur.scopes = { ...cur.scopes, ...t.scopes };
  }
  return [...byName.values()];
}

const leafValue = (node) => node.$value ?? node.value;
const isLeaf = (node) => node && typeof node === 'object' && !Array.isArray(node) && ('$value' in node || ('value' in node && typeof node.value !== 'object'));

function cssValue(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v.replace(/\{([^}]+)\}/g, (_, p) => `var(--${p.trim().replace(/\./g, '-')})`);
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(cssValue).join(', ');
  if (v.hex) return v.hex;
  if (v.colorSpace && v.components) {
    if (v.colorSpace === 'srgb') return toHex([...v.components, v.alpha ?? 1]);
    return `color(${v.colorSpace} ${v.components.join(' ')}${v.alpha != null && v.alpha < 1 ? ' / ' + v.alpha : ''})`;
  }
  if ('value' in v && 'unit' in v) return `${v.value}${v.unit}`;
  if ('offsetX' in v) return [v.inset ? 'inset' : '', cssValue(v.offsetX), cssValue(v.offsetY), cssValue(v.blur), cssValue(v.spread), cssValue(v.color)].filter(Boolean).join(' ');
  return null;
}

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[\s_.]+/g, '-').toLowerCase();

/**
 * Reads tokens from JSON in any of the shapes people export:
 * a list of {name, value}, a flat map, W3C DTCG, or Tokens Studio.
 */
export function parseJson(data) {
  if (data && data.$taste) return fromStore(data);
  const out = [];
  if (Array.isArray(data)) {
    for (const t of data) if (t?.name && t.value != null) out.push({ name: t.name, value: cssValue(t.value) ?? String(t.value), type: mapType(t.type), description: t.description });
    return merge([], out);
  }
  const walk = (node, trail, inherited) => {
    if (isLeaf(node)) {
      const raw = leafValue(node);
      const type = node.$type || node.type || inherited;
      const css = node.$extensions?.taste?.css;
      const name = css || '--' + trail.map(kebab).join('-');
      const value = cssValue(raw);
      if (value !== null) out.push({ name, value, type: mapType(type), description: node.$description || node.description, scopes: node.$extensions?.taste?.scopes });
      else if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) out.push({ name: `${name}-${kebab(k)}`, value: cssValue(v) ?? String(v) });
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('$')) continue;
      if (typeof v === 'string' || typeof v === 'number') out.push({ name: '--' + [...trail, k].map(kebab).join('-').replace(/^-+/, ''), value: String(v) });
      else walk(v, [...trail, k], node.$type || inherited);
    }
  };
  walk(data, [], undefined);
  return merge([], out);
}

const TYPE_MAP = { color: 'color', dimension: 'dimension', spacing: 'dimension', sizing: 'dimension', borderRadius: 'dimension', fontFamily: 'fontFamily', fontFamilies: 'fontFamily', fontWeight: 'fontWeight', fontWeights: 'fontWeight', duration: 'duration', cubicBezier: 'easing', shadow: 'shadow', boxShadow: 'shadow', number: 'number' };
const mapType = (t) => TYPE_MAP[t];

/** Reads Taste's own file: one group per type, each key a CSS name without its dashes. */
export function fromStore(data) {
  const out = [];
  for (const [group, entries] of Object.entries(data)) {
    if (group.startsWith('$') || !entries || typeof entries !== 'object') continue;
    for (const [key, node] of Object.entries(entries)) {
      if (!node || typeof node !== 'object' || !('$value' in node)) continue;
      const t = { name: '--' + key, type: node.$type || group, value: String(node.$value) };
      if (node.$description) t.description = node.$description;
      const ext = node.$extensions?.taste;
      if (ext?.scope) t.scope = ext.scope;
      if (ext?.scopes && Object.keys(ext.scopes).length) t.scopes = ext.scopes;
      out.push(t);
    }
  }
  return out;
}

export function toStore(tokens) {
  const out = { $taste: 1 };
  for (const t of [...tokens].sort((a, b) => a.type.localeCompare(b.type))) {
    const node = { $type: t.type, $value: t.value };
    if (t.description) node.$description = t.description;
    const ext = {};
    if (t.scope && t.scope !== ':root') ext.scope = t.scope;
    if (t.scopes && Object.keys(t.scopes).length) ext.scopes = t.scopes;
    if (Object.keys(ext).length) node.$extensions = { taste: ext };
    (out[t.type] ??= {})[t.name.replace(/^--/, '')] = node;
  }
  return out;
}

/** Decides what a pasted or imported blob is and parses it. */
export function parseAny(text, hint = '') {
  const trimmed = text.trim();
  if (hint.endsWith('.json') || /^[[{]/.test(trimmed)) {
    try {
      return parseJson(JSON.parse(trimmed));
    } catch (e) {
      if (hint.endsWith('.json')) throw e;
    }
  }
  return parseCss(text);
}
