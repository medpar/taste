import { resolveItem } from '../core/project.js';
import { keepVariant, makeVariants, variantsOf } from '../core/variants.js';

/** Makes variants of a screen, one per label or `count` of them, and says what to do with them. */
export function variants(project, { item, labels = [], count } = {}) {
  const it = resolveItem(project, item || '');
  const made = makeVariants(project, it.id, { labels: [].concat(labels || []).filter(Boolean), count: Number(count) || undefined });
  const all = variantsOf(project, it.variantOf || it.id).length;
  return [
    `Made ${made.length} variant${made.length > 1 ? 's' : ''} of ${it.variantOf || it.id}, in a row below it on the canvas${all > made.length ? ` with the ${all - made.length} already there` : ''}:`,
    '',
    ...made.map((v) => `  ${v.path}  ${v.label}`),
    '',
    'Each starts as a copy of the original. Change each one toward its label, check it with `taste shot`, and leave the original as it is: the person compares them on the canvas and keeps one with `taste keep <variant>` or the Keep button.',
  ].join('\n');
}

export function keep(project, { item } = {}) {
  const it = resolveItem(project, item || '');
  const r = keepVariant(project, it.id);
  return `Kept ${it.id}: it is now ${r.id}. The other variants are in taste/.cache/trash, and the original as it was is in \`taste history ${r.id}\`.`;
}
