import fs from 'node:fs';
import path from 'node:path';
import { exists } from '../util.js';
import { groupOf } from './parse.js';

export const FORMATS = ['css', 'tailwind', 'dtcg', 'design-md', 'json'];

/** Groups tokens by the selector they are declared under, base scope first. */
function byScope(tokens) {
  const blocks = new Map();
  const add = (scope, name, value) => {
    if (!blocks.has(scope)) blocks.set(scope, []);
    blocks.get(scope).push([name, value]);
  };
  for (const t of tokens) add(t.scope || ':root', t.name, t.value);
  for (const t of tokens) for (const [scope, value] of Object.entries(t.scopes || {})) add(scope, t.name, value);
  return blocks;
}

function block(scope, decls, comments) {
  const body = decls.map(([n, v]) => `  ${n}: ${v};${comments?.get(n) ? ` /* ${comments.get(n)} */` : ''}`).join('\n');
  const [at, sel] = scope.includes(' | ') ? scope.split(' | ') : [null, scope];
  return at ? `${at} {\n  ${sel} {\n${body.replace(/^/gm, '  ')}\n  }\n}` : `${sel} {\n${body}\n}`;
}

/** Plain CSS custom properties. This is also what the canvas loads. */
export function toCss(tokens, { comments = false } = {}) {
  const notes = comments ? new Map(tokens.filter((t) => t.description).map((t) => [t.name, t.description.replace(/\*\//g, '')])) : null;
  return [...byScope(tokens)].map(([scope, decls], i) => block(scope, decls, i === 0 ? notes : null)).join('\n\n') + '\n';
}

const TW = /^--(color|font|text|font-weight|tracking|leading|breakpoint|container|spacing|radius|shadow|inset-shadow|drop-shadow|blur|ease|animate|aspect)-/;
const TW_PREFIX = { color: 'color', shadow: 'shadow', radius: 'radius', space: 'spacing' };

function tailwindName(t) {
  if (TW.test(t.name)) return null;
  const bare = t.name.replace(/^--/, '');
  const g = groupOf(t);
  if (t.type === 'fontFamily') return `--font-${bare.replace(/^font-?/, '') || bare}`;
  if (t.type === 'easing') return `--ease-${bare.replace(/^ease-?/, '') || bare}`;
  if (g === 'type' && t.type === 'dimension' && /size|text/.test(bare)) return `--text-${bare}`;
  return TW_PREFIX[g] ? `--${TW_PREFIX[g]}-${bare.replace(new RegExp(`^${TW_PREFIX[g]}-`), '')}` : null;
}

/**
 * Tailwind v4: the variables as they are, then an `@theme inline` block that
 * maps them into Tailwind's namespaces, so `bg-p-chrome` follows `--p-chrome`.
 */
export function toTailwind(tokens) {
  const direct = tokens.filter((t) => TW.test(t.name));
  const mapped = tokens.map((t) => [tailwindName(t), t]).filter(([n]) => n);
  const lines = [...direct.map((t) => `  ${t.name}: ${t.value};`), ...mapped.map(([n, t]) => `  ${n}: var(${t.name});`)];
  const rest = tokens.filter((t) => !TW.test(t.name) || t.scopes);
  return `${rest.length ? toCss(rest) + '\n' : ''}@theme inline {\n${lines.join('\n')}\n}\n`;
}

const alias = (value, byName) => {
  const m = /^var\((--[\w-]+)\)$/.exec(value);
  const hit = m && byName.get(m[1]);
  return hit ? `{${hit.type}.${hit.name.slice(2)}}` : value;
};

const DTCG_TYPE = { easing: 'cubicBezier', other: undefined };

/** W3C Design Tokens (DTCG) JSON for other tools. Values stay CSS strings, references become aliases. */
export function toDtcg(tokens) {
  const byName = new Map(tokens.map((t) => [t.name, t]));
  const out = {};
  for (const t of tokens) {
    const type = t.type in DTCG_TYPE ? DTCG_TYPE[t.type] : t.type;
    const node = { ...(type ? { $type: type } : {}), $value: alias(t.value, byName) };
    if (t.description) node.$description = t.description;
    if (t.scopes) node.$extensions = { modes: Object.fromEntries(Object.entries(t.scopes).map(([k, v]) => [k, alias(v, byName)])) };
    (out[t.type] ??= {})[t.name.slice(2)] = node;
  }
  return JSON.stringify(out, null, 2) + '\n';
}

export const toJson = (tokens) => JSON.stringify(tokens.map(({ name, type, value, description, scopes }) => ({ name, type, value, description, scopes })), null, 2) + '\n';

const yamlKey = (k) => (/^[A-Za-z_][\w-]*$/.test(k) ? k : JSON.stringify(k));
const yamlValue = (v) => (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(v) ? v : JSON.stringify(String(v)));
function yaml(obj, indent = 0) {
  return Object.entries(obj)
    .map(([k, v]) => (v && typeof v === 'object' ? `${' '.repeat(indent)}${yamlKey(k)}:\n${yaml(v, indent + 2)}` : `${' '.repeat(indent)}${yamlKey(k)}: ${yamlValue(v)}`))
    .join('\n');
}

/** Strips the prefix every token of a group shares, so `--p-radius-sm` reads as `sm`. */
function shortNames(list) {
  const parts = list.map((t) => t.name.slice(2).split('-'));
  let common = 0;
  while (parts.length > 1 && parts.every((p) => p.length > common + 1 && p[common] === parts[0][common])) common++;
  const one = (name) => name.replace(/^(radius|rounded|space|spacing|color|text|font|duration)-(?=.)/, '');
  return list.map((t, i) => [parts.length > 1 ? parts[i].slice(common).join('-') : one(parts[i].join('-')), t]);
}

function designTokens(project, tokens) {
  const of = (g) => tokens.filter((t) => groupOf(t) === g && !/^var\(/.test(t.value));
  const map = (list) => Object.fromEntries(shortNames(list).map(([k, t]) => [k, t.value]));
  const out = { version: 'alpha', name: project.name };
  const colors = of('color');
  if (colors.length) out.colors = map(colors);
  const type = of('type');
  const sizes = type.filter((t) => t.type === 'dimension' && /size|text/.test(t.name) && !/leading|line|tracking|letter/.test(t.name));
  const family = type.find((t) => t.type === 'fontFamily');
  if (sizes.length) {
    out.typography = Object.fromEntries(
      shortNames(sizes).map(([k, t]) => {
        const suffix = t.name.split('-').pop();
        const find = (re) => type.find((x) => re.test(x.name) && x.name.endsWith('-' + suffix) && x !== t)?.value;
        const entry = { ...(family ? { fontFamily: family.value.split(',')[0].replace(/["']/g, '').trim() } : {}), fontSize: t.value };
        const lh = find(/leading|line-height|lh/);
        const ls = find(/tracking|letter/);
        if (lh) entry.lineHeight = lh;
        if (ls) entry.letterSpacing = ls;
        return [k, entry];
      }),
    );
  }
  const px = (list) => list.filter((t) => /^-?[\d.]+(px|rem|em)$/.test(t.value));
  if (px(of('radius')).length) out.rounded = map(px(of('radius')));
  if (px(of('space')).length) out.spacing = map(px(of('space')));
  const durations = of('motion').filter((t) => t.type === 'duration');
  const ease = of('motion').find((t) => t.type === 'easing');
  if (durations.length) out.motion = Object.fromEntries(shortNames(durations).map(([k, t]) => [k, { duration: t.value, ...(ease ? { timingFunction: ease.value } : {}) }]));
  return out;
}

function designBody(project, tokens) {
  const described = tokens.filter((t) => t.description);
  const roles = described.length ? described.map((t) => `- \`${t.name}\`: ${t.description}`).join('\n') : '_Describe what each token is for in the Tokens panel; the descriptions land here._';
  return `# ${project.name} design system

## How to use this file

The front matter holds the token values and is generated by Taste
(\`taste tokens export --format design-md\`). The prose below is yours: it is
kept when the tokens are exported again.

## Rules for agents

- Use a token for every colour, radius, shadow, spacing step, font size and
  duration. A literal value in a screen is a defect unless the design system
  has no token for it, in which case add the token first.
- Prefer the semantic token (\`text-secondary\`) over the raw one (\`gray-500\`).
- Colour reports state. Do not add a colour to decorate.
- Check contrast after changing a text or surface colour: \`taste tokens lint\`.

## What each token is for

${roles}
`;
}

/** Google's DESIGN.md: token front matter plus prose. Existing prose in taste/DESIGN.md is kept. */
export function toDesignMd(project, tokens) {
  const front = `---\n${yaml(designTokens(project, tokens))}\n---\n`;
  const file = path.join(project.root, 'DESIGN.md');
  let body = designBody(project, tokens);
  if (exists(file)) {
    const cur = fs.readFileSync(file, 'utf8');
    const m = /^---\n[\s\S]*?\n---\n?/.exec(cur);
    const kept = (m ? cur.slice(m[0].length) : cur).trim();
    if (kept) body = kept + '\n';
  }
  return `${front}\n${body}`;
}

export function exportTokens(project, tokens, format) {
  if (format === 'css') return toCss(tokens, { comments: true });
  if (format === 'tailwind') return toTailwind(tokens);
  if (format === 'dtcg') return toDtcg(tokens);
  if (format === 'json') return toJson(tokens);
  if (format === 'design-md') return toDesignMd(project, tokens);
  throw new Error(`Unknown format "${format}". Use one of: ${FORMATS.join(', ')}.`);
}
