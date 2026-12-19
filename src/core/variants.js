import fs from 'node:fs';
import path from 'node:path';
import { removeItems } from './items.js';
import { patchLayout, readLayout } from './layout.js';
import { itemPath, kindOf, pagesDir, scan, splitId } from './project.js';
import { keepVersion } from './versions.js';
import { TasteError, exists, parseMeta, readHead, writeFile } from './util.js';

/**
 * Variations: copies of a screen that each try one direction, in a row below
 * it. A variant's first-line comment names its original and what it tries:
 * `<!-- taste variant-of="01-home.html" label="Quieter header" -->`.
 * Keeping one writes it over the original and moves the variants to the trash.
 */

const MAX = 6;
const GAP = 80;
const ROW_GAP = 140;

const draft = (id) => ['html', 'jsx'].includes(kindOf(path.basename(id)));

/** Sets keys in a screen's meta comment, adding the comment when there is none. `null` removes a key. */
export function setMeta(source, keys, kind) {
  const m = /^([ \t]*(?:<!--|\/\/|\/\*|\{\/\*)[ \t]*taste\b)([^\n]*?)([ \t]*(?:-->|\*\/\}|\*\/)?[ \t]*)$/m.exec(source.split('\n').slice(0, 5).join('\n'));
  const attr = (k, v) => `${k}="${String(v).replace(/"/g, "'")}"`;
  if (m) {
    let rest = m[2];
    for (const [k, v] of Object.entries(keys)) {
      rest = rest.replace(new RegExp(`\\s*\\b${k}=(?:"[^"]*"|'[^']*'|\\S+)`), '');
      if (v != null) rest += ` ${attr(k, v)}`;
    }
    return source.replace(m[0], `${m[1]}${rest}${m[3]}`);
  }
  const added = Object.entries(keys).filter(([, v]) => v != null).map(([k, v]) => attr(k, v)).join(' ');
  if (!added) return source;
  return kind === 'jsx' ? `// taste ${added}\n${source}` : `<!-- taste ${added} -->\n${source}`;
}

/** The variants of a screen, in file order. */
export function variantsOf(project, id) {
  const { page, file } = splitId(id);
  return (scan(project).find((p) => p.slug === page)?.items || []).filter((it) => it.variantOf === `${page}/${file}`);
}

/** The original of a variant, or the screen itself. */
export const originalOf = (project, it) => (it.variantOf && exists(itemPath(project, it.variantOf)) ? it.variantOf : it.id);

/** A free row below the original, past its other variants, that overlaps nothing else on the page. */
function spots(project, page, file, n, from) {
  const layout = readLayout(project, page);
  const o = layout[file];
  if (!o) return [];
  const taken = Object.entries(layout).filter(([f]) => f !== file && !from.includes(f)).map(([, b]) => b);
  const row = (y) => Array.from({ length: n }, (_, i) => ({ x: o.x + (from.length + i) * (o.w + GAP), y, w: o.w, h: o.h }));
  const hits = (a, b) => a.x < b.x + (b.w || 0) && b.x < a.x + a.w && a.y < b.y + (b.h || 0) && b.y < a.y + a.h;
  const first = from.length ? layout[from[0]]?.y ?? o.y + o.h + ROW_GAP : o.y + o.h + ROW_GAP;
  let y = first;
  for (let k = 0; k < 50; k++) {
    const boxes = row(y);
    const hit = taken.filter((b) => boxes.some((a) => hits(a, b)));
    if (!hit.length) return boxes;
    y = Math.max(...hit.map((b) => b.y + (b.h || 0))) + ROW_GAP;
  }
  return row(y);
}

/**
 * Makes variants of a screen: one per label, or `count` of them. Each starts
 * as a copy for the agent, or the person, to change. Returns their ids.
 */
export function makeVariants(project, ref, { labels = [], count } = {}) {
  const base = (scan(project).flatMap((p) => p.items).find((i) => i.id === ref) || null) ?? null;
  if (!base || !draft(base.id)) throw new TasteError(`${ref} is not a screen file. Variants are made of HTML and JSX screens.`);
  const id = originalOf(project, base);
  const { page, file } = splitId(id);
  const n = Math.min(MAX, Math.max(1, labels.length || count || 1));
  const source = fs.readFileSync(itemPath(project, id), 'utf8');
  const ext = path.extname(file);
  const stem = file.slice(0, -ext.length);
  const dir = path.join(pagesDir(project), page);
  const siblings = variantsOf(project, id).map((v) => v.file);
  const made = [];
  let k = 2;
  for (let i = 0; i < n; i++) {
    while (exists(path.join(dir, `${stem}.v${k}${ext}`))) k++;
    const name = `${stem}.v${k}${ext}`;
    const label = labels[i]?.trim() || `Variant ${k}`;
    writeFile(path.join(dir, name), setMeta(source, { 'variant-of': file, label, title: null }, kindOf(file)));
    made.push(name);
  }
  const boxes = spots(project, page, file, n, siblings);
  patchLayout(project, page, Object.fromEntries(made.map((f, i) => [f, boxes[i]]).filter(([, b]) => b)));
  return made.map((f) => ({ id: `${page}/${f}`, path: path.relative(project.repo, path.join(dir, f)), label: parseMeta(readHead(path.join(dir, f))).label }));
}

/**
 * Keeps one variant: its content goes into the original, without the variant
 * line, and every variant of that screen goes to the trash. The original as
 * it was becomes a version. Returns what an undo needs.
 */
export function keepVariant(project, id) {
  const it = scan(project).flatMap((p) => p.items).find((i) => i.id === id);
  if (!it?.variantOf) throw new TasteError(`${id} is not a variant.`);
  const original = it.variantOf;
  if (!exists(itemPath(project, original))) throw new TasteError(`The original of ${id}, ${original}, is gone. Rename the variant to keep it.`);
  const before = fs.readFileSync(itemPath(project, original), 'utf8');
  const title = parseMeta(before.slice(0, 2048)).title ?? null; // the original keeps its name
  const text = setMeta(fs.readFileSync(itemPath(project, id), 'utf8'), { 'variant-of': null, label: null, title }, it.kind);
  const kept = keepVersion(project, original, before);
  writeFile(itemPath(project, original), text.replace(/^(?:<!--|\/\/)[ \t]*taste[ \t]*(?:-->)?\n/, ''));
  const trash = removeItems(project, variantsOf(project, original).map((v) => v.id));
  return { id: original, kept, trash };
}
