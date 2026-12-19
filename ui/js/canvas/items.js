import { h } from '../dom.js';
import { S, commentsOf, isFrame } from '../store.js';
import { sizeLabel } from './sizing.js';

/** The DOM of one canvas item. `el._x` fields keep the parts that change. */

export const NOTE_COLORS = { yellow: '#fff1a8', pink: '#ffd4de', blue: '#cfe5ff', green: '#d5f0d8', white: '#f4f4f2' };

export function createEl(it) {
  const kind = isFrame(it) ? 'frame' : it.kind;
  const el = h(`div.item.item-${kind}`, { 'data-id': it.id });
  el._name = h('b');
  el._meta = h('span');
  el._label = h('div.item-label', {}, el._name, el._meta);
  el._body = h('div.item-body');
  el._marks = h('div.item-marks');
  el.append(el._label, el._body, el._marks, h(`div.handle.handle-${kind === 'frame' ? 'e' : 'se'}`, { 'data-handle': kind === 'frame' ? 'e' : 'se' }));
  if (kind === 'note') el._body.append((el._text = h('div.note-text')));
  if (kind === 'image') el._body.append((el._img = h('img', { draggable: false, decoding: 'async', alt: it.title })));
  return el;
}

export function place(el, it) {
  el.style.left = `${it.x}px`;
  el.style.top = `${it.y}px`;
  el.style.width = `${it.w}px`;
  el.style.height = `${it.h}px`;
  el.style.zIndex = it.z || 0;
  el.style.setProperty('--w', it.w);
}

export function updateEl(el, it) {
  place(el, it);
  if (!el._label.querySelector('input')) el._name.textContent = it.title;
  if (isFrame(it)) {
    el._meta.replaceChildren(String(it.w), it.kind === 'live' ? ' live' : '', it.variantOf ? ' variant' : '', it.changed ? h('span.is-changed', {}, ' changed') : '');
  }
  if (it.kind === 'note') {
    el.style.setProperty('--note', NOTE_COLORS[it.color] || NOTE_COLORS.yellow);
    if (!el._text.isContentEditable && el._text.textContent !== it.text) el._text.textContent = it.text;
  }
  if (it.kind === 'image' && el._img.getAttribute('src') !== it.src) el._img.src = it.src;
}

/** Where a comment's pin goes inside its item: the top-right corner of the element, a point, or the item's corner. */
export function pinPoint(c, it, rect) {
  const r = rect || c.anchor?.rect;
  if (r) return [r[0] + r[2], r[1]];
  if (c.anchor?.point) return c.anchor.point;
  return [it.w, 0];
}

/**
 * Draws pins and outlines for an item.
 * @param rects live element rectangles by comment id, from the frame, when it is mounted
 * @param hover the element under the pointer in comment mode: {rect}
 */
export function renderMarks(el, it, { rects, hover, onPin }) {
  const out = [];
  const box = (r, cls) => h(`div.outline${cls}`, { style: { left: `${r[0]}px`, top: `${r[1]}px`, width: `${r[2]}px`, height: `${r[3]}px` } });
  if (hover?.rect) out.push(box(hover.rect, hover.peek ? '.is-peek' : '.is-hover'));
  if (S.element?.item === it.id && S.element.rect) {
    const r = S.element.rect;
    const p = S.element.node?.prect;
    // The parent in dots, as Paper draws it, so the element's place in the flow can be seen.
    if (p && p[2] && p[3]) out.push(box(p, '.is-parent'));
    out.push(h('div.outline.is-picked', { style: { left: `${r[0]}px`, top: `${r[1]}px`, width: `${r[2]}px`, height: `${r[3]}px` } }, h('i.handle.is-nw'), h('i.handle.is-ne'), h('i.handle.is-sw'), h('i.handle.is-se')));
    out.push(h('div.el-name', { style: { left: `${r[0]}px`, top: `${r[1]}px` } }, S.element.node?.name || S.element.anchor?.tag || ''));
    out.push(h('div.el-size', { style: { left: `${r[0] + r[2] / 2}px`, top: `${r[1] + r[3]}px` } }, sizeLabel(S.element)));
  }
  for (const c of commentsOf(it.id)) {
    const selected = S.comment === c.id;
    if (c.status === 'closed' && !selected && S.filter !== 'closed') continue;
    const rect = rects?.[c.id] || c.anchor?.rect;
    if (selected && rect) out.push(box(rect, '.is-comment'));
    const [x, y] = pinPoint(c, it, rects?.[c.id]);
    // A pin on the corner of the picked element steps clear of its handle.
    const pr = S.element?.item === it.id ? S.element.rect : null;
    const clear = pr && Math.abs(pr[0] + pr[2] - x) < 2 && Math.abs(pr[1] - y) < 2;
    out.push(
      h(
        'button.pin',
        {
          class: `is-${c.status}${selected ? ' is-selected' : ''}${clear ? ' is-clear' : ''}`,
          style: { left: `${x}px`, top: `${y}px` },
          'aria-label': `Comment ${c.n}${c.status === 'addressed' ? ', addressed' : ''}: ${c.body}`,
          'aria-expanded': String(selected),
          'data-comment': c.id,
          onclick: (e) => {
            e.stopPropagation();
            onPin(c);
          },
        },
        String(c.n),
        c.status === 'addressed' ? h('i.pin-dot') : null,
      ),
    );
  }
  el._marks.replaceChildren(...out);
}
