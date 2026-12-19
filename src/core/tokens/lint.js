import fs from 'node:fs';
import path from 'node:path';
import { exists } from '../util.js';
import { contrast, distance, over, parseColor } from './color.js';
import { groupOf } from './parse.js';

/**
 * Checks that make a token set better: contrast, duplicates, off-scale steps,
 * unused tokens and literal values in screens. Each finding is
 * `{level: 'warn' | 'info', rule, message, tokens: string[], where?: string[]}`.
 */

/** Follows `var(--x)` to a concrete value, within the base scope. */
function resolve(value, byName, depth = 0) {
  const m = /^var\((--[\w-]+)(?:\s*,\s*(.+))?\)$/.exec(String(value).trim());
  if (!m || depth > 8) return value;
  const next = byName.get(m[1]);
  return next ? resolve(next.value, byName, depth + 1) : (m[2] ?? value);
}

const TEXT = /(^|-)(text|foreground|fg|ink|label|heading|body)(-|$)/;
const SURFACE = /(^|-)(background|bg|surface|canvas|chrome|card|popover|page|paper)(-|$)/;
const SOFT = /(inverse|disabled|placeholder|on-|muted|tertiary|quaternary|faint|subtle|-[3-9]$)/;

function contrastChecks(tokens, byName) {
  const out = [];
  const color = (t) => parseColor(resolve(t.value, byName));
  const colors = tokens.filter((t) => t.type === 'color');
  const check = (fg, bg, min, level) => {
    const [f, b] = [color(fg), color(bg)];
    if (!f || !b) return;
    const base = b[3] < 1 ? over(b, [1, 1, 1, 1]) : b;
    const ratio = contrast(over(f, base), base);
    if (ratio < min) out.push({ level, rule: 'contrast', message: `${fg.name} on ${bg.name} is ${ratio.toFixed(1)}:1; ${min < 4.5 ? 'secondary text and icons need' : 'body text needs'} ${min}:1.`, tokens: [fg.name, bg.name] });
  };
  const paired = new Set();
  for (const t of colors) {
    const m = /^(.*)-foreground$/.exec(t.name);
    const bg = m && byName.get(m[1] || '--background');
    if (bg) {
      paired.add(t.name);
      check(t, bg, 4.5, 'warn');
    }
  }
  const surfaces = colors.filter((t) => SURFACE.test(t.name.slice(2)) && !/foreground|hover|active|scrim|overlay/.test(t.name)).slice(0, 3);
  for (const t of colors) {
    const n = t.name.slice(2);
    if (paired.has(t.name) || !TEXT.test(n) || SURFACE.test(n)) continue;
    for (const s of surfaces) check(t, s, SOFT.test(n) ? 3 : 4.5, SOFT.test(n) ? 'info' : 'warn');
  }
  return out;
}

function duplicateChecks(tokens, byName) {
  const out = [];
  const colors = tokens.filter((t) => t.type === 'color' && !/^var\(/.test(t.value)).map((t) => ({ t, c: parseColor(resolve(t.value, byName)) })).filter((x) => x.c);
  const seen = new Set();
  for (let i = 0; i < colors.length; i++) {
    if (seen.has(i)) continue;
    const same = [colors[i]];
    const near = [];
    for (let j = i + 1; j < colors.length; j++) {
      if (seen.has(j)) continue;
      const d = distance(colors[i].c, colors[j].c);
      if (d < 0.0005) {
        same.push(colors[j]);
        seen.add(j);
      } else if (d < 0.012) near.push(colors[j]);
    }
    if (same.length > 1) out.push({ level: 'info', rule: 'duplicate', message: `${same.length} tokens share the value ${colors[i].t.value}. Keep one and point the others at it with var().`, tokens: same.map((x) => x.t.name) });
    for (const x of near) out.push({ level: 'info', rule: 'near-duplicate', message: `${colors[i].t.name} (${colors[i].t.value}) and ${x.t.name} (${x.t.value}) are nearly identical. One is probably enough.`, tokens: [colors[i].t.name, x.t.name] });
  }
  return out;
}

function scaleChecks(tokens) {
  const out = [];
  const px = (t) => (/^-?[\d.]+px$/.test(t.value) ? parseFloat(t.value) : /^-?[\d.]+rem$/.test(t.value) ? parseFloat(t.value) * 16 : null);
  const odd = tokens.filter((t) => groupOf(t) === 'space' && px(t) !== null && px(t) > 4 && px(t) % 2 !== 0 && px(t) < 200);
  if (odd.length) out.push({ level: 'info', rule: 'scale', message: `${odd.length} spacing values sit off a 2px grid (${odd.slice(0, 4).map((t) => `${t.name}: ${t.value}`).join(', ')}).`, tokens: odd.map((t) => t.name) });
  const radii = new Set(tokens.filter((t) => groupOf(t) === 'radius' && px(t) !== null && px(t) < 100).map(px));
  if (radii.size > 7) out.push({ level: 'info', rule: 'scale', message: `${radii.size} different corner radii. Most systems need four or five.`, tokens: tokens.filter((t) => groupOf(t) === 'radius').map((t) => t.name) });
  return out;
}

/** Screen, kit and style sources that can reference a token. */
function sources(project) {
  const files = [];
  const walk = (d, depth = 0) => {
    if (!exists(d) || depth > 3) return;
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p, depth + 1);
      else if (/\.(html|jsx|tsx|css)$/.test(f.name)) files.push(p);
    }
  };
  walk(path.join(project.root, 'pages'));
  walk(path.join(project.root, 'kit'));
  for (const s of project.config.styles || []) if (!/^https?:/.test(s) && exists(path.resolve(project.root, s))) files.push(path.resolve(project.root, s));
  return files.map((p) => {
    try {
      return { rel: path.relative(project.repo, p), screen: p.includes(`${path.sep}pages${path.sep}`), text: fs.readFileSync(p, 'utf8') };
    } catch {
      return null;
    }
  }).filter(Boolean);
}

function usageChecks(project, tokens) {
  const out = [];
  const files = sources(project);
  if (!files.some((f) => f.screen)) return out;
  const all = files.map((f) => f.text).join('\n') + tokens.map((t) => t.value + Object.values(t.scopes || {}).join(' ')).join('\n');
  const unused = tokens.filter((t) => !all.includes(`var(${t.name}`) && !all.includes(`${t.name},`) && !all.includes(`${t.name})`));
  if (unused.length && unused.length < tokens.length) out.push({ level: 'info', rule: 'unused', message: `${unused.length} tokens are not used by any screen or stylesheet on the canvas.`, tokens: unused.map((t) => t.name) });
  const byHex = new Map(tokens.filter((t) => /^#[0-9a-f]{6}$/i.test(t.value)).map((t) => [t.value.toLowerCase(), t.name]));
  const literal = new Map();
  for (const f of files.filter((x) => x.screen)) {
    f.text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        const name = byHex.get(m[0].toLowerCase());
        if (!name) continue;
        if (!literal.has(name)) literal.set(name, { hex: m[0], where: [] });
        literal.get(name).where.push(`${f.rel}:${i + 1}`);
      }
    });
  }
  for (const [name, { hex, where }] of literal) out.push({ level: 'warn', rule: 'literal', message: `${hex} is written out in ${where.length} place${where.length > 1 ? 's' : ''}; use var(${name}).`, tokens: [name], where: where.slice(0, 12) });
  return out;
}

function themeChecks(tokens) {
  const themed = tokens.filter((t) => t.type === 'color' && t.scopes);
  const plain = tokens.filter((t) => t.type === 'color' && !t.scopes && !/^var\(/.test(t.value));
  if (themed.length < 4 || !plain.length || plain.length > themed.length) return [];
  return [{ level: 'info', rule: 'theme', message: `${plain.length} colours have no value in the other theme (${plain.slice(0, 4).map((t) => t.name).join(', ')}).`, tokens: plain.map((t) => t.name) }];
}

export function lintTokens(project, tokens) {
  const byName = new Map(tokens.map((t) => [t.name, t]));
  return [...contrastChecks(tokens, byName), ...usageChecks(project, tokens), ...duplicateChecks(tokens, byName), ...scaleChecks(tokens), ...themeChecks(tokens)];
}

export function lintReport(findings) {
  if (!findings.length) return 'No issues found.';
  const warn = findings.filter((f) => f.level === 'warn').length;
  const lines = [`${findings.length} findings, ${warn} worth fixing`];
  for (const f of findings) {
    lines.push('', `${f.level === 'warn' ? 'warn' : 'note'} [${f.rule}] ${f.message}`);
    if (f.where) lines.push(...f.where.map((w) => '  ' + w));
    else if (f.tokens.length > 2) lines.push('  ' + f.tokens.slice(0, 16).join(', ') + (f.tokens.length > 16 ? ', …' : ''));
  }
  return lines.join('\n');
}
