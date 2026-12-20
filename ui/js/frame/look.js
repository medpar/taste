/**
 * How a screen looks on the canvas, loaded before agent.js in every artboard
 * iframe: motion held still, and a token scope (a dark theme) shown on demand.
 */
(() => {
  if (window.__tasteLook || window.parent === window) return;

  // Motion holds still on the canvas: a running animation gives the frame a layer of its own, and WebKit
  // (Safari, the Mac app) then draws the whole canvas at 1x and stretches it as you zoom in. Using the
  // screen plays it again.
  let moving = false;
  const held = new Set();
  function still() {
    if (moving || !document.getAnimations) return;
    for (const a of document.getAnimations()) {
      if (a.playState !== 'running') continue;
      if (a.effect && a.effect.getComputedTiming().endTime === Infinity) {
        a.cancel();
        held.add(a);
      } else
        try {
          a.finish();
        } catch {}
    }
  }
  function motion(on) {
    moving = on;
    dispatchEvent(new Event('taste-motion'));
    if (on) held.forEach((a) => a.play());
    if (on) held.clear();
    else still();
  }

  // A token scope shown on the canvas, such as a dark theme: the attributes and classes its selector asks
  // for go on the elements it names (":root[data-theme=dark]" sets data-theme on <html>).
  let themed = [];
  let scopeNow = '';
  const q = (sel, all) => {
    try {
      return all ? [...document.querySelectorAll(sel)] : document.querySelector(sel);
    } catch {
      return all ? [] : null;
    }
  };
  function applyTheme() {
    for (const part of scopeNow.split(',')) {
      const sel = part.trim();
      if (!sel || sel.startsWith('@') || /[\s>+~]/.test(sel.replace(/\[[^\]]*\]/g, ''))) continue;
      const attrs = [...sel.matchAll(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g)];
      let base = sel.replace(/\[[^\]]*\]/g, '');
      let classes = [];
      if (base && !q(base)) {
        classes = [...base.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
        base = base.replace(/\.[\w-]+/g, '');
      }
      const els = base && base !== ':root' && base !== 'html' ? q(base, true) : [document.documentElement];
      for (const el of els) {
        for (const [, k, v = ''] of attrs)
          if (el.getAttribute(k) !== v) {
            themed.push([el, k, el.getAttribute(k)]);
            el.setAttribute(k, v);
          }
        for (const c of classes)
          if (!el.classList.contains(c)) {
            themed.push([el, 'class', c]);
            el.classList.add(c);
          }
      }
    }
  }
  function theme(scope) {
    for (const [el, k, v] of themed.reverse()) k === 'class' ? el.classList.remove(v) : v == null ? el.removeAttribute(k) : el.setAttribute(k, v);
    themed = [];
    scopeNow = scope || '';
    applyTheme();
  }

  const retheme = () => scopeNow && applyTheme();
  let soon = 0;
  addEventListener('animationstart', () => moving || soon || (soon = setTimeout(() => ((soon = 0), still()), 30)), true);
  window.__tasteLook = { still, motion, theme, retheme, moving: () => moving };
})();
