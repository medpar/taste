/**
 * Which element a click on the canvas means, and where a dragged element
 * would land. Loaded before agent.js in every artboard iframe; agent.js turns
 * the elements these return into numbers the canvas can talk about.
 */
(() => {
  if (window.__tastePlace || window.parent === window) return;

  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|HEAD|BR)$/;
  const usable = (n) => n && n.nodeType === 1 && !SKIP.test(n.tagName) && !/^taste-(frame-agent|marks)$/.test(n.id) && !n.hasAttribute('data-taste-paint');
  const box = (el) => el.getBoundingClientRect();
  const same = (a, b) => Math.abs(a.left - b.left) < 1.5 && Math.abs(a.top - b.top) < 1.5 && Math.abs(a.width - b.width) < 1.5 && Math.abs(a.height - b.height) < 1.5;
  const page = () => {
    const d = document.documentElement;
    return { width: Math.max(d.scrollWidth, innerWidth), height: Math.max(d.scrollHeight, innerHeight) };
  };

  /** The locked element that holds `el` (or `el` itself): such elements are passed over by clicks on the canvas. */
  const locked = (el) => (el && el.closest && el.closest('[data-locked]')) || null;

  /**
   * A wrapper that only holds the page: as wide as the screen and nearly as
   * tall, or exactly the size of its parent. A click goes through it, as a
   * click on an artboard goes through to what is on it.
   */
  function wrapper(el) {
    const r = box(el);
    const p = el.parentElement;
    if (p && p !== document.body && p !== document.documentElement && same(r, box(p))) return true;
    if (p !== document.body) return false;
    const g = page();
    return r.width >= g.width - 2 && r.height >= g.height * 0.9;
  }

  /** From the outermost element down to `el`, under the body. */
  function chain(el) {
    const out = [];
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) out.unshift(n);
    return out;
  }

  /**
   * The element a click picks, as design tools choose it.
   * - 'deep' (⌘-click): the innermost element under the point.
   * - 'top': the outermost element under the point that is not a page wrapper.
   * - 'near' with `from`: the child, on the way to the point, of the nearest
   *   ancestor of `from` that holds the point, so clicks stay at the depth you
   *   are working at (a sibling of `from`, or of one of its ancestors); else as 'top'.
   * - 'into' with `from`: the child of `from` under the point (double-click).
   */
  function pick(target, mode, from) {
    if (!usable(target) || target === document.body || target === document.documentElement) return null;
    if (mode === 'deep') return target;
    const path = chain(target);
    if (mode === 'into' && from && from.contains(target) && from !== target) return path[path.indexOf(from) + 1] || target;
    if ((mode === 'near' || mode === 'into') && from) {
      // The nearest ancestor of what is picked that holds the point: its child on the way to the point.
      for (let a = from.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
        if (a.contains(target) && a !== target && !wrapper(a)) return path[path.indexOf(a) + 1] || target;
      }
    }
    for (const n of path) if (!wrapper(n)) return n;
    return target;
  }

  /** How a container lays out its children: along a row, down a column, or as a free grid. */
  function flow(el) {
    const cs = getComputedStyle(el);
    if (/flex/.test(cs.display)) return /column/.test(cs.flexDirection) ? 'col' : 'row';
    if (/grid/.test(cs.display)) return 'grid';
    return 'col';
  }

  const VOID = /^(AREA|BASE|BR|COL|EMBED|HR|IMG|INPUT|LINK|META|SOURCE|TRACK|WBR|SVG|PATH|CANVAS|VIDEO|IFRAME|TEXTAREA|SELECT)$/i;
  const holds = (el) => !VOID.test(el.tagName) && !(el.children.length === 0 && (el.textContent || '').trim());
  const inFlow = (el) => !/absolute|fixed/.test(getComputedStyle(el).position) && getComputedStyle(el).display !== 'none';

  /**
   * Where elements dragged to a point would go: next to the child of a
   * container the point is over, before or after it along the container's
   * flow, or inside an empty container. Returns `{ref, where, line}` where
   * `line` is the insertion mark in the frame's viewport, or null.
   */
  function drop(x, y, dragged) {
    const inside = (n) => dragged.some((d) => d === n || d.contains(n));
    let under = document.elementsFromPoint(x, y).find((n) => usable(n) && n !== document.documentElement && !inside(n) && !locked(n));
    if (!under) return null;
    // The container: the element under the point when it takes children (a flex or grid container, an empty
    // one, or a block of boxes) and the point is well inside it; else the parent of the element under the
    // point. A block of text lines that is not the dragged elements' own parent passes the drop on to its
    // parent, so a heading and its paragraph are not split by accident.
    const home = dragged[0] && dragged[0].parentElement;
    // A block takes them too when it lays out boxes, not only lines of text (a heading and a paragraph).
    const leaf = (n) => n.children.length === 0;
    const takes = (n) => {
      if (!holds(n)) return false;
      const kids = [...n.children].filter(usable);
      return /flex|grid/.test(getComputedStyle(n).display) || !kids.length || kids.some((k) => !leaf(k));
    };
    let container = under === document.body ? document.body : under.parentElement;
    if (under !== document.body && takes(under)) {
      const r = box(under);
      const edge = Math.min(12, r.width / 4, r.height / 4);
      if (x > r.left + edge && x < r.right - edge && y > r.top + edge && y < r.bottom - edge) container = under;
    }
    while (container && container !== document.body && (inside(container) || locked(container) || (container !== home && container !== under && !takes(container)))) container = container.parentElement;
    if (!container) return null;
    const kids = [...container.children].filter((c) => usable(c) && inFlow(c) && !dragged.includes(c));
    const dir = flow(container);
    const cr = box(container);
    if (!kids.length) {
      if (container === document.body || !holds(container)) return null;
      return { ref: container, where: 'inside', line: [cr.left + 4, cr.top + 4, cr.width - 8, 0], box: [cr.left, cr.top, cr.width, cr.height] };
    }
    // The first child whose middle comes after the point: the dragged elements go before it, or last when there is none.
    const before = (r) => (dir === 'row' ? x < r.left + r.width / 2 : dir === 'col' ? y < r.top + r.height / 2 : y < r.top || (y <= r.bottom && x < r.left + r.width / 2));
    const next = kids.find((c) => before(box(c))) || null;
    const ref = next || kids[kids.length - 1];
    const where = next ? 'before' : 'after';
    const r = box(ref);
    const row = dir === 'row' || (dir === 'grid' && Math.abs(r.top - box(kids[0]).top) < 2 && kids.length > 1);
    const line = row ? [where === 'before' ? r.left - 1 : r.right + 1, r.top, 0, r.height] : [r.left, where === 'before' ? r.top - 1 : r.bottom + 1, r.width, 0];
    return { ref, where, line, box: [cr.left, cr.top, cr.width, cr.height] };
  }

  /** The children a box drawn over the screen selects: those of `from`'s parent, else of the page's own level. */
  function within(rect, from) {
    let container = from && from.parentElement;
    if (!container) {
      container = document.body;
      for (;;) {
        const kids = [...container.children].filter(usable);
        if (kids.length === 1 && wrapper(kids[0])) container = kids[0];
        else break;
      }
    }
    const [x, y, w, hh] = rect;
    return [...container.children].filter((c) => {
      if (!usable(c) || locked(c) || getComputedStyle(c).visibility === 'hidden') return false;
      const r = box(c);
      return r.width && r.height && r.left < x + w && r.right > x && r.top < y + hh && r.bottom > y;
    });
  }

  window.__tastePlace = { pick, drop, within, locked, flow };
})();
