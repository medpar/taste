import { canEdit } from '../cloud.js';
import { h } from '../dom.js';
import { icon } from '../icons.js';
import { cam } from './camera.js';
import { S, commentsOf, isFrame, isLocked } from '../store.js';
import { fitNote, saveGrown } from './notefit.js';
import { sizeLabel } from './sizing.js';
import { dragMarks } from './press.js';

/** The DOM of one canvas item. `el._x` fields keep the parts that change. */

export const NOTE_COLORS = { yellow: '#fff1a8', pink: '#ffd4de', blue: '#cfe5ff', green: '#d5f0d8', white: '#f4f4f2' };

/** What a screen offers on its label, shown on hover and when it is selected. */
function acts(it) {
  const draft = it.kind === 'html' || it.kind === 'jsx';
  const act = (name, iconName, title, text) => h('button.item-act', { 'data-act': name, title, 'aria-label': text || title.split('  ')[0], class: text ? 'has-text' : '' }, icon(iconName, 12), text ? h('span.item-act-text', {}, text) : null);
  return h(
    'span.item-acts',
    {},
    draft ? act('history', 'clock', 'History: compare with earlier versions  ⇧H') : null,
    draft && canEdit() ? act('variations', 'variants', 'Variations: try other directions side by side  ⇧V') : null,
    act('preview', 'play', 'Preview as in a browser: links and buttons work  P', 'Preview'),
  );
}

/** Lazily mounts label action buttons (history, variations, preview) on first hover or selection. */
export function ensureActs(el, it) {
  if (!el || el._acts || !isFrame(it)) return;
  el._acts = acts(it);
  el._label.append(el._acts);
}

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
  const prev = el._box;
  // Position items with left/top (not translate3d) so resting items do not get 1x-capped GPU layers
  // that blur at high zoom in WebKit or consume VRAM across large canvases.
  if (el._dragged) {
    el._dragged = false;
    el.style.transform = '';
  }
  if (!prev || prev.x !== it.x) el.style.left = `${it.x}px`;
  if (!prev || prev.y !== it.y) el.style.top = `${it.y}px`;
  if (!prev || prev.w !== it.w) {
    el.style.width = `${it.w}px`;
    el.style.setProperty('--w', it.w);
  }
  if (!prev || prev.h !== it.h) el.style.height = `${it.h}px`;
  const z = it.z || 0;
  if (!prev || prev.z !== z) el.style.zIndex = z;
  el._box = { x: it.x, y: it.y, w: it.w, h: it.h, z };
}

/** Smooth zero-layout visual offset while an item is actively dragged; cleared by place() on drop. */
export function offsetEl(el, dx, dy) {
  if (!el) return;
  el._dragged = !!(dx || dy);
  el.style.transform = el._dragged ? `translate(${dx}px, ${dy}px)` : '';
}

export function updateEl(el, it) {
  place(el, it);
  const locked = isLocked(it);
  if (el._locked !== locked) {
    el._locked = locked;
    el.classList.toggle('is-locked', locked);
    el._lock?.remove();
    el._lock = locked ? h('span.item-lock', { title: it.locked ? 'Locked' : 'The page is locked' }, icon('padlock', 11)) : null;
    if (el._lock) el._label.insertBefore(el._lock, el._name);
  }
  if (!el._label.querySelector('input') && el._name.textContent !== it.title) el._name.textContent = it.title;
  if (isFrame(it)) {
    const metaKey = `${it.w}|${it.kind}|${it.variantOf ? 1 : 0}|${it.changed || 0}|${it.signIn ? 1 : 0}|${it.syncError || ''}`;
    if (el._metaKey !== metaKey) {
      el._metaKey = metaKey;
      el._meta.replaceChildren(String(it.w), it.kind === 'live' ? ' live' : '', it.variantOf ? ' variant' : '', it.changed ? h('span.is-changed', { title: `Changed ${new Date(it.changed).toLocaleString()}` }, ' changed') : '', it.signIn ? h('span.is-behind', { title: 'The app asks for a sign-in. Sign in from Live app in the left panel.' }, ' sign in') : it.syncError ? h('span.is-behind', { title: it.syncError }, ' not updated') : '');
    }
  }
  if (it.kind === 'note') {
    const color = NOTE_COLORS[it.color] || NOTE_COLORS.yellow;
    if (el._noteColor !== color) {
      el._noteColor = color;
      el.style.setProperty('--note', color);
    }
    if (!el._text.isContentEditable && el._text.textContent !== it.text) el._text.textContent = it.text;
    if (fitNote(el, it)) saveGrown(it);
  }
  if (it.kind === 'image' && el._img.getAttribute('src') !== it.src) el._img.src = it.src;
}

/** Whether Option is held: the picked element then shows its distances. */
let measuring = false;
export const setMeasuring = (on) => (measuring = on);

/**
 * The distances between two rectangles, as lines: from the inner one to the
 * edges of the one around it, or across the gap between two apart.
 */
export function distances(a, b) {
  const box = (r) => ({ l: r[0], t: r[1], r: r[0] + r[2], b: r[1] + r[3], cx: r[0] + r[2] / 2, cy: r[1] + r[3] / 2 });
  const A = box(a);
  const B = box(b);
  const inside = (i, o) => i.l >= o.l && i.r <= o.r && i.t >= o.t && i.b <= o.b;
  const out = [];
  const hline = (x1, x2, y) => x2 - x1 >= 0.5 && out.push({ x: x1, y, w: x2 - x1, h: 0, d: x2 - x1 });
  const vline = (y1, y2, x) => y2 - y1 >= 0.5 && out.push({ x, y: y1, w: 0, h: y2 - y1, d: y2 - y1 });
  const [i, o] = inside(A, B) ? [A, B] : inside(B, A) ? [B, A] : [null, null];
  if (i) {
    hline(o.l, i.l, i.cy);
    hline(i.r, o.r, i.cy);
    vline(o.t, i.t, i.cx);
    vline(i.b, o.b, i.cx);
    return out;
  }
  const midY = Math.max(A.t, B.t) < Math.min(A.b, B.b) ? (Math.max(A.t, B.t) + Math.min(A.b, B.b)) / 2 : A.cy;
  const midX = Math.max(A.l, B.l) < Math.min(A.r, B.r) ? (Math.max(A.l, B.l) + Math.min(A.r, B.r)) / 2 : A.cx;
  if (A.r <= B.l) hline(A.r, B.l, midY);
  if (B.r <= A.l) hline(B.r, A.l, midY);
  if (A.b <= B.t) vline(A.b, B.t, midX);
  if (B.b <= A.t) vline(B.b, A.t, midX);
  return out;
}

function measureMarks(from, to) {
  const marks = [h('div.outline.is-measure', { style: { left: `${to[0]}px`, top: `${to[1]}px`, width: `${to[2]}px`, height: `${to[3]}px` } })];
  for (const l of distances(from, to)) {
    marks.push(h(`div.measure.${l.w ? 'is-h' : 'is-v'}`, { style: { left: `${l.x}px`, top: `${l.y}px`, width: `${l.w}px`, height: `${l.h}px` } }));
    marks.push(h('div.measure-label', { style: { left: `${l.x + l.w / 2}px`, top: `${l.y + l.h / 2}px` } }, String(Math.round(l.d * 10) / 10)));
  }
  return marks;
}

/** The box around rectangles `[x, y, w, h]`. */
export function around(list) {
  if (!list.length) return [0, 0, 0, 0];
  const x0 = Math.min(...list.map((r) => r[0]));
  const y0 = Math.min(...list.map((r) => r[1]));
  const x1 = Math.max(...list.map((r) => r[0] + r[2]));
  const y1 = Math.max(...list.map((r) => r[1] + r[3]));
  return [x0, y0, x1 - x0, y1 - y0];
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
  const picked = S.element?.item === it.id && S.element.rect ? S.element.rect : null;
  // Option held: distances from the picked element to the one under the pointer, or to its parent.
  if (measuring && picked) out.push(...measureMarks(picked, hover?.peek && hover.rect ? hover.rect : S.element.node?.prect?.[2] ? S.element.node.prect : [0, 0, it.w, it.h]));
  else if (hover?.rect) out.push(box(hover.rect, hover.peek ? '.is-peek' : '.is-hover'));
  if (picked) {
    const r = S.element.rect;
    const p = S.element.node?.prect;
    const many = S.elements.length > 1;
    // The parent in dots, as Paper draws it, so the element's place in the flow can be seen.
    if (p && p[2] && p[3]) out.push(box(p, '.is-parent'));
    if (many) {
      // Each picked element, and the box around them all with its size.
      for (const e of S.elements) if (e.rect) out.push(box(e.rect, '.is-also'));
      const b = around(S.elements.map((e) => e.rect).filter(Boolean));
      out.push(box(b, '.is-group'));
      out.push(h('div.el-size', { style: { left: `${b[0] + b[2] / 2}px`, top: `${b[1] + b[3]}px` } }, `${S.elements.length} picked · ${Math.round(b[2])} × ${Math.round(b[3])}`));
    } else {
      out.push(h('div.outline.is-picked', { class: S.element.node?.locked ? 'is-locked' : '', style: { left: `${r[0]}px`, top: `${r[1]}px`, width: `${r[2]}px`, height: `${r[3]}px` } }, ['nw', 'ne', 'sw', 'se'].map((c) => h(`i.handle.is-${c}`, { 'data-corner': c }))));
      out.push(h('div.el-name', { class: r[1] * cam.z < 20 ? 'is-top' : '', style: { left: `${r[0]}px`, top: `${r[1]}px` } }, S.element.node?.locked ? icon('padlock', 10) : null, S.element.node?.name || S.element.anchor?.tag || ''));
      out.push(h('div.el-size', { style: { left: `${r[0] + r[2] / 2}px`, top: `${r[1] + r[3]}px` } }, sizeLabel(S.element)));
    }
  }
  out.push(...dragMarks(it));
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
          'aria-label': `Comment ${c.n}${c.status === 'addressed' ? ', to review' : c.status === 'closed' ? ', closed' : ''}: ${c.body}`,
          'aria-expanded': String(selected),
          'data-comment': c.id,
          onclick: (e) => {
            e.stopPropagation();
            onPin(c);
          },
        },
        String(c.n),
      ),
    );
  }
  if (!out.length && !el._marks.childElementCount) return;
  el._marks.replaceChildren(...out);
}
