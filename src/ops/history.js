import fs from 'node:fs';
import { itemPath, resolveItem } from '../core/project.js';
import { listVersions, readVersion, restoreVersion } from '../core/versions.js';

/** Lines added and removed between two texts, counted as multisets: enough to tell a small edit from a rewrite. */
function churn(a, b) {
  const count = new Map();
  for (const l of a.split('\n')) count.set(l, (count.get(l) || 0) + 1);
  let added = 0;
  for (const l of b.split('\n')) {
    const n = count.get(l) || 0;
    if (n) count.set(l, n - 1);
    else added++;
  }
  const removed = [...count.values()].reduce((s, n) => s + n, 0);
  return `+${added} -${removed}`;
}

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown time');

/**
 * Earlier versions of a screen. With no version, lists them with how far each
 * is from now; with one, prints it; with restore, puts it back.
 */
export function history(project, { item, version, restore } = {}) {
  const it = resolveItem(project, item || '');
  if (version && restore) {
    restoreVersion(project, it.id, version);
    return `Restored ${it.id} to ${version === 'head' ? 'the last commit' : `the version of ${when(new Date(Number(version)))}`}. What it was a moment ago is kept as a version.`;
  }
  if (version) return readVersion(project, it.id, version);
  const list = listVersions(project, it.id);
  if (!list.length) return `${it.id} has no earlier versions yet. Taste keeps one each time the screen changes while the canvas is open, and the last commit once it differs.`;
  const now = fs.readFileSync(itemPath(project, it.id), 'utf8');
  const rows = list.map((x) => `${x.v.padEnd(14)} ${when(x.at).padEnd(22)} ${churn(readVersion(project, it.id, x.v), now).padEnd(10)} ${x.label || ''}`.trimEnd());
  return [`${list.length} earlier version${list.length > 1 ? 's' : ''} of ${it.id}, newest first. Lines are what changed from then to now.`, '', ...rows, '', `Read one: taste history ${it.id} <version>. Put one back: add --restore.`].join('\n');
}
