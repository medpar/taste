import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { kindOf } from './project.js';
import { TasteError } from './util.js';

/**
 * What changed in the taste/ folder since a git revision (the last commit by
 * default): screens, styles, kit components and tokens added, changed or
 * removed, each with a short diff. This is how an agent finds the edits a
 * person made on the canvas, to bring them into the codebase.
 */

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });

const NOISE = new Set(['layout.json']); // where things sit on the canvas, not what they look like

export function designChanges(project, { since = 'HEAD', item, context = 1 } = {}) {
  let top;
  try {
    top = git(project.root, ['rev-parse', '--show-toplevel']).trim();
  } catch {
    throw new TasteError('The taste/ folder is not in a git repository, so there is no history to compare with.');
  }
  let head;
  try {
    head = git(top, ['log', '-1', '--format=%h %s', since, '--']).trim();
  } catch {
    throw new TasteError(`There is no commit "${since}" in this repository.`);
  }
  const rel = path.relative(fs.realpathSync(top), fs.realpathSync(project.root)).split(path.sep).join('/') || '.'; // git gives the real path
  const scope = item ? `${rel}/pages/${item}` : rel;
  const tracked = git(top, ['-c', 'core.quotepath=false', 'diff', '--name-status', '--no-renames', since, '--', scope])
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [s, file] = l.split('\t');
      return { status: s[0] === 'A' ? 'added' : s[0] === 'D' ? 'removed' : 'changed', file };
    });
  const fresh = git(top, ['-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard', '--', scope])
    .split('\n')
    .filter(Boolean)
    .map((file) => ({ status: 'added', file }));

  const changedFiles = tracked.filter((f) => {
    if (f.status !== 'changed') return false;
    const inside = path.posix.relative(rel, f.file);
    return !inside.startsWith('.cache/') && !inside.startsWith('comments/') && !NOISE.has(inside.split('/').at(-1));
  });
  // Fetch all unified diffs in a single git invocation instead of one process per file.
  const diffByFile = changedFiles.length
    ? splitUnifiedDiff(git(top, ['-c', 'core.quotepath=false', 'diff', `-U${context}`, '--no-color', '--no-renames', since, '--', ...changedFiles.map((f) => f.file)]))
    : new Map();

  const files = [];
  for (const f of [...tracked, ...fresh]) {
    const inside = path.posix.relative(rel, f.file);
    if (inside.startsWith('.cache/') || inside.startsWith('comments/')) continue; // comments have their own tools
    const parts = inside.split('/');
    const kind = parts[0] === 'pages' && parts.length === 3 ? kindOf(parts[2]) || (parts[2] === 'page.json' ? 'page' : 'other') : area(parts[0]);
    const id = parts[0] === 'pages' && parts.length === 3 && !['page', 'other'].includes(kind) ? `${parts[1]}/${parts[2]}` : null;
    const entry = { file: inside, status: f.status, id, kind };
    if (NOISE.has(parts.at(-1))) entry.note = 'positions on the canvas only';
    else if (f.status === 'changed') entry.diff = hunks(diffByFile.get(f.file) ?? git(top, ['diff', `-U${context}`, '--no-color', since, '--', f.file]));
    files.push(entry);
  }
  files.sort((a, b) => order(a) - order(b) || a.file.localeCompare(b.file));
  return { since, head, files };
}

/** Splits a multi-file `git diff --no-renames` output into one block per repo-relative path. */
function splitUnifiedDiff(raw) {
  const out = new Map();
  if (!raw) return out;
  const sections = raw.split(/(?=^diff --git )/m);
  for (const sec of sections) {
    if (!sec.startsWith('diff --git ')) continue;
    const nl = sec.indexOf('\n');
    const hdr = (nl < 0 ? sec : sec.slice(0, nl)).slice(11);
    const mid = (hdr.length - 1) / 2;
    if (Number.isInteger(mid) && hdr[mid] === ' ' && hdr.startsWith('a/') && hdr.slice(mid + 1) === 'b/' + hdr.slice(2, mid)) {
      out.set(hdr.slice(2, mid), sec);
    }
  }
  return out;
}

const area = (dir) => ({ styles: 'stylesheet', kit: 'component', tokens: 'tokens', comments: 'comment', references: 'reference' })[dir] || 'other';
const order = (f) => (f.id ? 0 : f.kind === 'component' ? 1 : f.kind === 'tokens' ? 2 : f.kind === 'stylesheet' ? 3 : f.kind === 'page' ? 4 : 5);

/** The hunks of a unified diff, without its header, and long lines cut down to the part that changed. */
function hunks(diff) {
  const lines = diff.split('\n');
  const start = lines.findIndex((l) => l.startsWith('@@'));
  if (start < 0) return diff.includes('Binary') ? ['(binary file)'] : [];
  const out = [];
  let minus = [];
  let plus = [];
  const flush = () => {
    if (minus.length === plus.length)
      minus.forEach((m, i) => {
        const [a, b] = shorten(m, plus[i]);
        out.push('-' + a, '+' + b);
      });
    else out.push(...minus.map((m) => '-' + cut(m)), ...plus.map((p) => '+' + cut(p)));
    minus = [];
    plus = [];
  };
  for (const l of lines.slice(start)) {
    if (l.startsWith('-')) {
      if (plus.length) flush();
      minus.push(l.slice(1));
    } else if (l.startsWith('+')) plus.push(l.slice(1));
    else {
      flush();
      if (l.startsWith('@@')) out.push(l.replace(/ @@.*/, ' @@'));
      else if (l && !l.startsWith('\\')) out.push(' ' + cut(l.slice(1)));
    }
  }
  flush();
  return out;
}

const WIDE = 220;
const cut = (s) => (s.length > WIDE ? s.slice(0, WIDE) + ' …' : s);

/** Two versions of a long line, cut to what differs with some context on each side. */
function shorten(a, b) {
  if (a.length <= WIDE && b.length <= WIDE) return [a, b];
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const from = Math.max(0, i - 70);
  const pick = (s) => (from ? '… ' : '') + s.slice(from, Math.min(s.length, s.length - j + 70)) + (j > 70 ? ' …' : '');
  return [pick(a), pick(b)];
}
