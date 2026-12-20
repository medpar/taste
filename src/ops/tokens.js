import fs from 'node:fs';
import path from 'node:path';
import { FORMATS, exportTokens } from '../core/tokens/export.js';
import { lintReport, lintTokens } from '../core/tokens/lint.js';
import { GROUPS } from '../core/tokens/parse.js';
import { renameToken } from '../core/tokens/rename.js';
import { allTokens, importTokens, removeToken, setToken } from '../core/tokens/store.js';
import { TasteError, writeFile } from '../core/util.js';

const DEFAULT_OUT = { css: 'tokens/export/tokens.css', tailwind: 'tokens/export/theme.css', dtcg: 'tokens/export/tokens.dtcg.json', json: 'tokens/export/tokens.json', 'design-md': 'DESIGN.md' };

/** `*` matches any run of characters; a pattern without one matches anywhere in the name. */
function makeMatcher(pattern) {
  if (!pattern.includes('*')) return (name) => name.includes(pattern);
  const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  return (name) => re.test(name);
}

const pick = (project, { group, groups, filter }) => {
  let tokens = allTokens(project);
  const wanted = [group, ...(groups || [])].filter(Boolean);
  if (wanted.length) tokens = tokens.filter((t) => wanted.includes(t.group) || wanted.includes(t.type));
  if (filter) {
    const match = makeMatcher(filter);
    tokens = tokens.filter((t) => match(t.name));
  }
  return tokens;
};

function list(project, opts = {}) {
  const tokens = pick(project, opts);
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

/** `taste tokens <action>`: list, set, rename, rm, import, export, lint. */
export async function tokens(project, { action = 'list', name, value, to, scope, set, type, description, file, text, replace, format = 'css', out, write, group, groups, filter, entries } = {}) {
  if (action === 'list' && format && format !== 'css' && format !== 'text') return exportTokens(project, pick(project, { group, groups, filter }), format);
  if (action === 'list') return list(project, { group, groups, filter });
  if (action === 'batch') return batch(project, entries || []);
  if (action === 'set') {
    const t = setToken(project, { name, value, scope, set, type, description });
    return `${t.name}: ${scope ? `[${scope}] ${t.scopes?.[scope]}` : t.value}  (set ${t.set})`;
  }
  if (action === 'rename') {
    if (!name || !to) throw new TasteError('Usage: taste tokens rename <--old> <--new>');
    const r = renameToken(project, name, to.startsWith('--') ? to : `--${to}`, set);
    return `${name} is now ${r.name}${r.files.length ? `, in ${r.files.length} file${r.files.length > 1 ? 's' : ''}: ${r.files.join(', ')}` : ''}.`;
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
  throw new TasteError('Usage: taste tokens [list|set|rename|rm|import|export|lint]');
}

/**
 * Creates, changes, renames and deletes tokens in one call. Each entry names
 * a token; `value` creates or changes it, `newName` renames it, `delete`
 * removes it. Errors are reported per entry.
 */
function batch(project, entries) {
  if (!entries.length) throw new TasteError('Give at least one token.');
  const out = [];
  let cached = null;
  const current = () => (cached ??= allTokens(project));
  for (const e of entries) {
    try {
      const name = e.name.startsWith('--') ? e.name : `--${e.name}`;
      const have = current().find((t) => t.name === name && (!e.set || t.set === e.set));
      if (e.delete) {
        removeToken(project, name, e.set);
        cached = null;
        out.push(`${name}: deleted`);
        continue;
      }
      if (e.newName) {
        if (!have) throw new TasteError('no such token');
        const to = e.newName.startsWith('--') ? e.newName : `--${e.newName}`;
        const r = renameToken(project, name, to, have.set);
        if (e.value != null || e.description != null) setToken(project, { name: to, value: e.value != null ? String(e.value) : undefined, scope: e.scope, set: have.set, description: e.description });
        cached = null;
        out.push(`${name}: renamed to ${to}${r.files.length ? ` (and in ${r.files.length} file${r.files.length > 1 ? 's' : ''})` : ''}`);
        continue;
      }
      if (e.value == null && e.description == null) throw new TasteError('give value, newName, description or delete');
      // Paper's kinds (spacing, radius, fontSize…) are all dimensions here, so only Taste's own types pass through.
      const type = ['color', 'easing', 'duration', 'fontFamily', 'fontWeight', 'dimension', 'number', 'shadow'].includes(e.type) ? e.type : undefined;
      const t = setToken(project, { name, value: e.value != null ? String(e.value) : have?.value, scope: e.scope, set: e.set || have?.set, type, description: e.description });
      cached = null;
      out.push(`${t.name}: ${have ? 'updated' : 'created'} ${e.scope ? `[${e.scope}] ` : ''}${e.value ?? ''}`.trimEnd());
    } catch (err) {
      out.push(`${e.name}: error, ${err.message}`);
    }
  }
  return out.join('\n');
}
