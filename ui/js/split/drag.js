import { h } from '../dom.js';

/**
 * Dragging a tab. Along the row it moves the tab; below the row it may land
 * on a zone the page offers (beside the page on screen, or beside, before or
 * in place of a pane), which lights up with what a drop does. Pointer events,
 * not HTML drag and drop, so the drag carries on over the panes' frames.
 *
 * ctx: { list: the row's tab list, drop(at): the tab moves to index `at`
 * among the other tabs, zones(): [{ rect, label, run }] }.
 */

let until = 0;
/** A click that ends a drag does not also open the tab. */
export const justDragged = () => performance.now() < until;

const inside = (r, x, y) => x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height;

export function startDrag(e, tab, ctx) {
  if (e.button !== 0 || e.pointerType === 'touch') return;
  const handle = e.currentTarget;
  const from = handle.closest('.tab');
  const x0 = e.clientX;
  const y0 = e.clientY;
  let on = false;
  let ghost = null;
  let mark = null;
  let target = null;
  let ghostW = 0;
  let ghostH = 0;
  let rowRect = null;
  let tabMetrics = [];
  let cachedZones = [];
  let latest = null;
  let raf = 0;

  const spot = (x) => {
    const at = tabMetrics.findIndex((m) => x < m.mid);
    return at < 0 ? tabMetrics.length : at;
  };

  function begin() {
    on = true;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {}
    document.documentElement.classList.add('is-dragging-tab');
    from.classList.add('is-dragged');
    const words = [...from.querySelectorAll('.tab-project, .tab-name')].map((el) => el.textContent);
    ghost = h('div.tab-ghost', { 'aria-hidden': 'true' }, words.join(' '));
    mark = h('div.drop-mark', { 'aria-hidden': 'true' }, h('span'));
    document.body.append(ghost, mark);
    // Measure once on drag start so pointermove triggers zero layout thrashing.
    ghostW = ghost.offsetWidth;
    ghostH = ghost.offsetHeight;
    rowRect = ctx.list.getBoundingClientRect();
    tabMetrics = [...ctx.list.querySelectorAll('.tab')]
      .filter((el) => el !== from)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, mid: r.left + r.width / 2 };
      });
    cachedZones = ctx.zones();
  }

  function show(x, y) {
    ghost.style.transform = `translate(${Math.min(x + 12, innerWidth - ghostW - 4)}px, ${Math.min(y + 10, innerHeight - ghostH - 4)}px)`;
    if (y < rowRect.bottom + 4) {
      const at = spot(x);
      const edge = tabMetrics[at] ? tabMetrics[at].left - 1 : tabMetrics.length ? tabMetrics.at(-1).right + 1 : rowRect.left;
      target = { at };
      return place('is-caret', { left: edge - 1, top: rowRect.top + 6, width: 2, height: rowRect.height - 6 });
    }
    const zone = cachedZones.find((z) => inside(z.hit || z.rect, x, y));
    target = zone ? { zone } : null;
    if (!zone) return mark.classList.remove('is-on');
    mark.firstChild.textContent = zone.label;
    place('is-zone', zone.rect);
  }

  function place(kind, r) {
    mark.className = `drop-mark is-on ${kind}`;
    Object.assign(mark.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }

  const paint = () => {
    raf = 0;
    if (latest) show(latest.clientX, latest.clientY);
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
    if (!on) begin();
    latest = ev;
    if (!raf) raf = requestAnimationFrame(paint);
  };
  const end = (ev, cancel = false) => {
    if (ev?.pointerId != null && ev.pointerId !== e.pointerId) return;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    removeEventListener('pointermove', move, true);
    removeEventListener('pointerup', up, true);
    removeEventListener('pointercancel', stop, true);
    removeEventListener('keydown', key, true);
    if (!on) return;
    until = performance.now() + 250;
    document.documentElement.classList.remove('is-dragging-tab');
    from.classList.remove('is-dragged');
    ghost.remove();
    mark.remove();
    if (cancel || !target) return;
    if (target.zone) target.zone.run();
    else ctx.drop(target.at);
  };
  const up = (ev) => end(ev);
  const stop = (ev) => end(ev, true);
  const key = (ev) => ev.key === 'Escape' && (ev.preventDefault(), ev.stopPropagation(), end(null, true));
  addEventListener('pointermove', move, true);
  addEventListener('pointerup', up, true);
  addEventListener('pointercancel', stop, true);
  addEventListener('keydown', key, true);
}
