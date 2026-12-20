import fs from 'node:fs';
import path from 'node:path';
import { exists } from '../util.js';
import { contrast, oklabDistance, over, parseColor, toOklab } from './color.js';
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
  const parsed = new Map();
  const color = (t) => {
    if (!parsed.has(t.name)) parsed.set(t.name, parseColor(resolve(t.value, byName)));
    return parsed.get(t.name);
  };
  const colors = tokens.filter((t) => t.type === 'color');
  const check = (fg, bg, min, level) => {
    const f = color(fg);
    const b = color(bg);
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
  const colors = [];
  for (const t of tokens) {
    if (t.type !== 'color' || /^var\(/.test(t.value)) continue;
    const c = parseColor(resolve(t.value, byName));
    if (!c) continue;
    colors.push({ t, alpha: c[3], lab: toOklab(c) });
  }
  const seen = new Set();
  for (let i = 0; i < colors.length; i++) {
    if (seen.has(i)) continue;
    const ci = colors[i];
    const same = [ci];
    const near = [];
    for (let j = i + 1; j < colors.length; j++) {
      if (seen.has(j)) continue;
      const cj = colors[j];
      if (Math.abs(ci.lab[0] - cj.lab[0]) >= 0.012) continue;
      const d = oklabDistance(ci.lab, ci.alpha, cj.lab, cj.alpha);
      if (d < 0.0005) {
        same.push(cj);
        seen.add(j);
      } else if (d < 0.012) near.push(cj);
    }
    if (same.length > 1) out.push({ level: 'info', rule: 'duplicate', message: `${same.length} tokens share the value ${ci.t.value}. Keep one and point the others at it with var().`, tokens: same.map((x) => x.t.name) });
    for (const x of near) out.push({ level: 'info', rule: 'near-duplicate', message: `${ci.t.name} (${ci.t.value}) and ${x.t.name} (${x.t.value}) are nearly identical. One is probably enough.`, tokens: [ci.t.name, x.t.name] });
  }
  return out;
}

function scaleChecks(tokens) {
  const out = [];
  const px = (t) => (/^-?[\d.]+px$/.test(t.value) ? parseFloat(t.value) : /^-?[\d.]+rem$/.test(t.value) ? parseFloat(t.value) * 16 : null);
  const odd = [];
  const radii = new Set();
  const radiusTokens = [];
  for (const t of tokens) {
    const g = t.group || groupOf(t);
    if (g === 'space') {
      const v = px(t);
      if (v !== null && v > 4 && v % 2 !== 0 && v < 200) odd.push(t);
    } else if (g === 'radius') {
      radiusTokens.push(t);
      const v = px(t);
      if (v !== null && v < 100) radii.add(v);
    }
  }
  if (odd.length) out.push({ level: 'info', rule: 'scale', message: `${odd.length} spacing values sit off a 2px grid (${odd.slice(0, 4).map((t) => `${t.name}: ${t.value}`).join(', ')}).`, tokens: odd.map((t) => t.name) });
  if (radii.size > 7) out.push({ level: 'info', rule: 'scale', message: `${radii.size} different corner radii. Most systems need four or five.`, tokens: radiusTokens.map((t) => t.name) });
  return out;
}

const fileScanCache = new Map(); // abs -> { ino, mtimeMs, size, refs: Set<string>, hexHits: [lowerHex, rawHex, line][] }
const REF_RE = /(?:var\(\s*|--[\w-]+\s*[,)])/g;
const VAR_NAME_RE = /--[\w-]+/;
const HEX_RE = /#[0-9a-fA-F]{6}\b/g;

function scanFile(abs, isScreen) {
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  const hit = fileScanCache.get(abs);
  if (hit && st.ino > 0 && hit.ino === st.ino && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.isScreen === isScreen) {
    return hit;
  }
  let text;
  try {
    text = fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
  // Extract every token referenced via `var(--x`, `--x,`, or `--x)` in one single O(bytes) pass.
  const refs = new Set();
  if (text.includes('--')) {
    let m;
    REF_RE.lastIndex = 0;
    while ((m = REF_RE.exec(text))) {
      const s = m[0];
      if (s.startsWith('var(')) {
        const rest = text.slice(m.index + 4, m.index + 100);
        const nm = /^--[\w-]+/.exec(rest.trimStart());
        if (nm) refs.add(nm[0]);
      } else {
        const nm = VAR_NAME_RE.exec(s);
        if (nm) refs.add(nm[0]);
      }
    }
  }
  const hexHits = [];
  if (isScreen && text.includes('#')) {
    let line = 1;
    let last = 0;
    let m;
    HEX_RE.lastIndex = 0;
    while ((m = HEX_RE.exec(text))) {
      let nl = text.indexOf('\n', last);
      while (nl !== -1 && nl < m.index) {
        line++;
        nl = text.indexOf('\n', nl + 1);
      }
      last = m.index;
      hexHits.push([m[0].toLowerCase(), m[0], line]);
    }
  }
  const entry = { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, isScreen, refs, hexHits };
  if (fileScanCache.size > 4000) fileScanCache.delete(fileScanCache.keys().next().value);
  fileScanCache.set(abs, entry);
  return entry;
}

/** Screen, kit and style sources that can reference a token. */
function sourcePaths(project) {
  const files = [];
  const walk = (d, isScreen, depth = 0) => {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const f of entries) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p, isScreen, depth + 1);
      else if (/\.(html|jsx|tsx|css)$/.test(f.name)) files.push({ abs: p, screen: isScreen });
    }
  };
  walk(path.join(project.root, 'pages'), true);
  walk(path.join(project.root, 'kit'), false);
  for (const s of project.config.styles || []) {
    if (!/^https?:/.test(s)) {
      const abs = path.resolve(project.root, s);
      if (exists(abs)) files.push({ abs, screen: false });
    }
  }
  return files;
}

function usageChecks(project, tokens) {
  const out = [];
  const paths = sourcePaths(project);
  if (!paths.some((f) => f.screen)) return out;
  const used = new Set();
  const byHex = new Map();
  for (const t of tokens) {
    if (/^#[0-9a-f]{6}$/i.test(t.value)) byHex.set(t.value.toLowerCase(), t.name);
    // Token-to-token references inside values & scopes
    const scanVal = (v) => {
      if (!v || !v.includes('--')) return;
      REF_RE.lastIndex = 0;
      let m;
      while ((m = REF_RE.exec(v))) {
        const s = m[0];
        const nm = s.startsWith('var(') ? /^--[\w-]+/.exec(v.slice(m.index + 4, m.index + 100).trimStart()) : VAR_NAME_RE.exec(s);
        if (nm) used.add(nm[0]);
      }
    };
    scanVal(t.value);
    if (t.scopes) for (const v of Object.values(t.scopes)) scanVal(v);
  }
  const literal = new Map();
  for (const f of paths) {
    const scanned = scanFile(f.abs, f.screen);
    if (!scanned) continue;
    for (const r of scanned.refs) used.add(r);
    if (f.screen && byHex.size && scanned.hexHits.length) {
      const rel = path.relative(project.repo, f.abs);
      for (const [lower, raw, line] of scanned.hexHits) {
        const name = byHex.get(lower);
        if (!name) continue;
        let hit = literal.get(name);
        if (!hit) literal.set(name, (hit = { hex: raw, where: [] }));
        hit.where.push(`${rel}:${line}`);
      }
    }
  }
  const unused = tokens.filter((t) => !used.has(t.name));
  if (unused.length && unused.length < tokens.length) out.push({ level: 'info', rule: 'unused', message: `${unused.length} tokens are not used by any screen or stylesheet on the canvas.`, tokens: unused.map((t) => t.name) });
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
