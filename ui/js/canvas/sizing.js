/** How a picked element sizes in its parent: shared by the design panel and the badge under the element. */

/** `a: b; c: d` into a map, as the element's own style attribute says it. */
export function parseStyle(s) {
  const map = new Map();
  for (const part of (s || '').split(/;(?![^(]*\))/)) {
    const i = part.indexOf(':');
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
  }
  return map;
}

/** Fixed, Fit (the content) or Fill (the parent): the size mode Paper shows after W and H. */
export function sizeMode(prop, own, node = {}) {
  const v = own.get(prop) || '';
  const along = (prop === 'width' && node.pflex === 'row') || (prop === 'height' && node.pflex === 'col');
  if (v === 'fit-content' || v === 'max-content') return 'fit';
  if (v === '100%' || v === 'stretch' || (along && /^1/.test(own.get('flex') || own.get('flex-grow') || ''))) return 'fill';
  if (!v) return node.leaf || prop === 'height' ? 'fit' : node.pflex && !along ? 'fill' : 'fixed';
  return 'fixed';
}

const WORD = { fit: 'Fit', fill: 'Fill' };

/** "Fill 640 × 21": the width's mode when it is not fixed, then the size. */
export function sizeLabel(el) {
  const r = el.rect || [0, 0, 0, 0];
  const mode = sizeMode('width', parseStyle(el.node?.inline || ''), el.node || {});
  return `${WORD[mode] ? WORD[mode] + ' ' : ''}${r[2]} × ${r[3]}`;
}
