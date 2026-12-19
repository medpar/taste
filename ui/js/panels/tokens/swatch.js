import { h } from '../../dom.js';
import { resolve, shownValue } from './model.js';

/** A small picture of the value: the colour, the type, the radius, the space, the shadow. */
export function swatch(t, big = false) {
  const v = resolve(shownValue(t));
  const cls = `span.tk-sw${big ? '.is-big' : ''}`;
  if (t.group === 'color') return h(`${cls}.is-color`, {}, h('i', { style: { background: v } }));
  if (t.group === 'type') {
    const family = t.type === 'fontFamily' ? v : null;
    const weight = t.type === 'fontWeight' ? v : null;
    const size = big && t.type === 'dimension' ? `min(${v}, 40px)` : null;
    return h(cls, {}, h('b.tk-aa', { style: { fontFamily: family, fontWeight: weight, fontSize: size } }, 'Aa'));
  }
  if (t.group === 'radius') return h(cls, {}, h('i.tk-radius', { style: big ? { borderRadius: `min(${v}, 40px)` } : { borderTopLeftRadius: `min(${v}, 8px)` } }));
  if (t.group === 'space') return h(cls, {}, h('i.tk-space', { style: { width: big ? `min(${v}, 100%)` : `min(14px, max(2px, calc(${/^[\d.]+(px|rem|em)$/.test(v) ? v : '8px'} / 2)))` } }));
  if (t.group === 'shadow') return h(cls, {}, h('i.tk-shadow', { style: { boxShadow: v } }));
  return h(cls);
}
