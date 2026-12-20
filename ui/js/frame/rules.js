/**
 * What a click means in a design that has no code of its own, for the player
 * (play.js): which screen a name points to, which item of a row of tabs or nav
 * items is the chosen one, and what a switch or a data-open button does.
 */
(() => {
  if (window.__tasteRules) return;

  // Names, made comparable: no accents, numbers in front, extension or punctuation; words in the singular.
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\.(html?|jsx|tsx)$/, '')
      .replace(/^\d+[-_ .]*/, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const words = (s) => norm(s).split(' ').filter((w) => w.length > 1).map((w) => w.replace(/ies$/, 'y').replace(/(?<=[^s])s$/, ''));
  const fileOf = (id) => id.split('/').pop();

  /** The screen a label names, if one does: the title or file name, best match first, near screens of the same kind. */
  // "Go to Settings", "Back to Departures", "Ver clientes": the words that only say "go there" come off.
  const GO = /^(go( back)? to|back to|open|view|see|show|visit|return to|ir a|volver a|abrir|ver)\s+/;

  function screenFor(label, screens, here) {
    const l = norm(label).replace(GO, '');
    if (!l || l.length > 40) return null;
    const lw = words(l);
    const me = screens.find((s) => s.id === here);
    let best = null;
    let top = 0;
    for (const s of screens) {
      if (s.variant) continue;
      let score = 0;
      for (const name of [s.title, fileOf(s.id)]) {
        const n = norm(name);
        const nw = words(name);
        if (n === l) score = Math.max(score, 100);
        else if (lw.length && lw.every((w) => nw.includes(w))) score = Math.max(score, 80 - (nw.length - lw.length) * 5);
      }
      if (!score) continue;
      if (me && s.page === me.page) score += 4;
      // A phone screen links to phone screens, a desktop one to desktop ones, when both exist.
      if (me && s.w <= 600 === me.w <= 600) score += 30;
      if (score > top) [best, top] = [s, score];
    }
    return best;
  }

  const labelOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || el.querySelector?.('img[alt]')?.alt || el.value || '').trim().split('\n')[0];

  /** Whether the page's own code answers clicks on this element (React props or an onclick). */
  function handles(el, stop) {
    for (let n = el; n && n !== stop?.parentElement && n !== document.body; n = n.parentElement) {
      if (n.onclick || n.hasAttribute('onclick')) return true;
      const key = Object.keys(n).find((k) => k.startsWith('__reactProps$'));
      const p = key && n[key];
      if (p && (p.onClick || p.onMouseDown || p.onPointerDown || p.onMouseUp || p.onPointerUp)) return true;
    }
    return false;
  }

  const MARK = /^(is-|has-)?(active|selected|current|checked|on|open|pressed)$|[-_](active|selected|current)$/;
  const MARK_ATTRS = ['aria-selected', 'aria-current', 'aria-pressed', 'aria-checked', 'data-active', 'data-selected', 'data-current', 'data-state'];
  /** How an element says it is the chosen one, if it does. */
  function markOf(el) {
    for (const c of el.classList) if (MARK.test(c)) return { cls: c };
    for (const a of MARK_ATTRS) {
      const v = el.getAttribute(a);
      if (v == null || v === 'false') continue;
      if (a === 'data-state' && !/^(active|on|checked|open|selected)$/.test(v)) continue;
      return { attr: a, value: v };
    }
    return null;
  }
  const sig = (el) => `${[...el.classList].sort().join(' ')}|${el.getAttribute('style') || ''}`;
  const alike = (a, b) => a.tagName === b.tagName && a.getAttribute('role') === b.getAttribute('role') && (!a.classList.length || [...a.classList].some((c) => !MARK.test(c) && b.classList.contains(c)));

  /**
   * A row of tabs, nav items or segments that `el` belongs to, and which of
   * them is chosen: by a class or attribute, or else as the one item that
   * looks different from all the others.
   */
  function groupOf(el) {
    for (let n = el, d = 0; n?.parentElement && d < 4; n = n.parentElement, d++) {
      const all = [...n.parentElement.children].filter((s) => s === n || alike(s, n));
      if (all.length < 2) continue;
      const marked = all.find(markOf);
      if (marked) return { item: n, marked, mark: markOf(marked) };
      if (all.length < 3) continue;
      const counts = new Map();
      for (const s of all) counts.set(sig(s), (counts.get(sig(s)) || 0) + 1);
      const odd = all.filter((s) => counts.get(sig(s)) === 1);
      if (odd.length === 1 && counts.size === 2) return { item: n, marked: odd[0], mark: { swap: true } };
    }
    return null;
  }

  /** Moves the selection of a group to the clicked item, with any tab panels it controls. */
  function choose({ item, marked, mark }) {
    if (item === marked) return;
    if (mark.cls) {
      marked.classList.remove(mark.cls);
      item.classList.add(mark.cls);
    } else if (mark.attr) {
      if (mark.attr === 'data-state') marked.setAttribute(mark.attr, 'inactive');
      else if (mark.attr.startsWith('aria-') && mark.attr !== 'aria-current') marked.setAttribute(mark.attr, 'false');
      else marked.removeAttribute(mark.attr);
      item.setAttribute(mark.attr, mark.value);
    } else {
      const [c, s] = [item.className, item.getAttribute('style')];
      item.className = marked.className;
      marked.className = c;
      marked.getAttribute('style') != null ? item.setAttribute('style', marked.getAttribute('style')) : item.removeAttribute('style');
      s != null ? marked.setAttribute('style', s) : marked.removeAttribute('style');
    }
    for (const [el, show] of [
      [marked, false],
      [item, true],
    ]) {
      const id = el.getAttribute('aria-controls') || el.querySelector('[aria-controls]')?.getAttribute('aria-controls');
      const panel = id && document.getElementById(id);
      if (panel) panel.hidden = !show;
    }
  }

  /** A switch, a pressed button or a disclosure flips. */
  function flip(el) {
    const t = el.closest('[role=switch],[aria-pressed],[aria-checked],[aria-expanded]');
    if (!t) return false;
    const a = t.hasAttribute('aria-pressed') ? 'aria-pressed' : t.hasAttribute('aria-expanded') ? 'aria-expanded' : 'aria-checked';
    const now = t.getAttribute(a) !== 'true';
    t.setAttribute(a, String(now));
    const panel = a === 'aria-expanded' && document.getElementById(t.getAttribute('aria-controls'));
    if (panel) panel.hidden = !now;
    return true;
  }

  /** `data-open`, `data-toggle` and `data-close` show and hide another element: a dialog, a menu, a panel. */
  function openClose(el) {
    const c = el.closest('[data-open],[data-toggle],[data-close]');
    if (!c) return false;
    const sel = c.getAttribute('data-open') || c.getAttribute('data-toggle') || c.getAttribute('data-close');
    const t = (sel && document.querySelector(sel)) || (c.hasAttribute('data-close') && c.closest('dialog,[role=dialog],[data-modal]'));
    if (!t) return false;
    const show = c.hasAttribute('data-open') ? true : c.hasAttribute('data-close') ? false : t.hidden || (t.tagName === 'DIALOG' && !t.open);
    if (t.tagName === 'DIALOG') show ? !t.open && t.showModal() : t.close();
    else t.hidden = !show;
    return true;
  }

  window.__tasteRules = { norm, fileOf, screenFor, labelOf, handles, groupOf, choose, flip, openClose };
})();
