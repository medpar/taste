import fs from 'node:fs';
import path from 'node:path';
import { FORMATS, exportTokens } from '../core/tokens/export.js';
import { lintReport, lintTokens } from '../core/tokens/lint.js';
import { GROUPS } from '../core/tokens/parse.js';
import { allTokens, importTokens, removeToken, setToken } from '../core/tokens/store.js';
import { TasteError, writeFile } from '../core/util.js';

const DEFAULT_OUT = { css: 'tokens/export/tokens.css', tailwind: 'tokens/export/theme.css', dtcg: 'tokens/export/tokens.dtcg.json', json: 'tokens/export/tokens.json', 'design-md': 'DESIGN.md' };

function list(project, { group, filter } = {}) {
  let tokens = allTokens(project);
  if (group) tokens = tokens.filter((t) => t.group === group);
  if (filter) tokens = tokens.filter((t) => t.name.includes(filter));
  if (!tokens.length) return 'No tokens. Import some: taste tokens import <file.css|file.json>';
  const lines = [];
  for (const g of GROUPS) {
    const part = tokens.filter((t) => t.group === g);
    if (!part.length) continue;
    lines.push(`${g} (${part.length})`);
    for (const t of part) {
      const modes = t.scopes ? '   ' + Object.entries(t.scopes).map(([s, v]) => `[${s}] ${v}`).join('  ') : '';
      lines.push(`  ${t.name.padEnd(30)} ${t.value}${modes}${t.description ? `   # ${t.description}` : ''}`);
    }
  }
  return lines.join('\n');
}

/** `taste tokens <action>`: list, set, rm, import, export, lint. */
export async function tokens(project, { action = 'list', name, value, scope, set, type, description, file, text, replace, format = 'css', out, write, group, filter } = {}) {
  if (action === 'list') return list(project, { group, filter });
  if (action === 'set') {
    const t = setToken(project, { name, value, scope, set, type, description });
    return `${t.name}: ${scope ? `[${scope}] ${t.scopes?.[scope]}` : t.value}  (set ${t.set})`;
  }
  if (action === 'rm') {
    removeToken(project, name, set);
    return `${name} removed.`;
  }
  if (action === 'import') {
    let body = text;
    let hint = '';
    if (!body) {
      if (!file) throw new TasteError('Usage: taste tokens import <file.css|file.json|url> [--set name] [--replace]');
      hint = file;
      body = /^https?:\/\//.test(file) ? await (await fetch(file)).text() : fs.readFileSync(path.resolve(file), 'utf8');
    }
    const r = importTokens(project, body, { set: set || 'tokens', mode: replace ? 'replace' : 'merge', hint });
    return `Set "${r.set}": ${r.total} tokens (${r.added} new, ${r.updated} updated).`;
  }
  if (action === 'export') {
    if (!FORMATS.includes(format)) throw new TasteError(`Unknown format "${format}". Use one of: ${FORMATS.join(', ')}.`);
    const body = exportTokens(project, allTokens(project), format);
    const target = out ? path.resolve(out) : write ? path.join(project.root, DEFAULT_OUT[format]) : null;
    if (!target) return body;
    writeFile(target, body);
    return `Wrote ${path.relative(process.cwd(), target)}.`;
  }
  if (action === 'lint') return lintReport(lintTokens(project, allTokens(project)));
  throw new TasteError('Usage: taste tokens [list|set|rm|import|export|lint]');
}
