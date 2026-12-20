import { h } from '../dom.js';

/**
 * The line between two panes of the split view. Dragging it, or the arrow
 * keys when it has the focus, moves width from one pane to the other;
 * double-clicking it shares their width evenly. No pane gets narrower than
 * MIN pixels.
 *
 * ctx: { split(): the split on screen, els(): its panes' elements in order, saved(): keeps the sizes }.
 */

export const MIN = 400;
const STEP = 24;

export function resizer(i, ctx) {
  const line = h('div.pane-divider', {
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-label': 'Resize panes',
    title: 'Drag to resize. Double-click to share the width evenly.',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    tabIndex: 0,
    style: { order: String(i * 2 + 1) },
  });
  const start = ctx.split();
  if (start) line.setAttribute('aria-valuenow', String(Math.round((start.sizes[i] / (start.sizes[i] + start.sizes[i + 1])) * 100)));

  /** Moves `px` of width from the pane after the line to the one before it. */
  function shift(px, knownTotal = 0) {
    const s = ctx.split();
    const els = ctx.els();
    if (!s || !els[i + 1]) return;
    const total = knownTotal || els.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
    if (!total) return;
    const pair = s.sizes[i] + s.sizes[i + 1];
    const min = Math.min(MIN / total, pair / 2);
    const a = Math.max(min, Math.min(pair - min, s.sizes[i] + px / total));
    s.sizes[i] = a;
    s.sizes[i + 1] = pair - a;
    els[i].style.flexGrow = String(s.sizes[i]);
    els[i + 1].style.flexGrow = String(s.sizes[i + 1]);
    line.setAttribute('aria-valuenow', String(Math.round((a / pair) * 100)));
  }

  line.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    line.setPointerCapture(e.pointerId);
    line.classList.add('is-dragging');
    document.documentElement.classList.add('is-resizing');
    const total = ctx.els().reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
    let x = e.clientX;
    let dxPending = 0;
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (!dxPending) return;
      shift(dxPending, total);
      dxPending = 0;
    };
    const move = (ev) => {
      dxPending += ev.clientX - x;
      x = ev.clientX;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const up = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        flush();
      }
      line.removeEventListener('pointermove', move);
      line.removeEventListener('pointerup', up);
      line.removeEventListener('pointercancel', up);
      line.classList.remove('is-dragging');
      document.documentElement.classList.remove('is-resizing');
      ctx.saved();
    };
    line.addEventListener('pointermove', move);
    line.addEventListener('pointerup', up);
    line.addEventListener('pointercancel', up);
  });

  line.addEventListener('dblclick', () => {
    const s = ctx.split();
    if (!s) return;
    const pair = s.sizes[i] + s.sizes[i + 1];
    const total = ctx.els().reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
    shift(((pair / 2 - s.sizes[i]) * total) | 0, total);
    ctx.saved();
  });

  line.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    shift((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? STEP * 4 : STEP));
    ctx.saved();
  });

  return line;
}
