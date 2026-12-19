/**
 * Runs inside every artboard iframe, for drafts and for proxied live screens.
 * The canvas cannot reach into a frame from another origin, so this script
 * answers its questions over postMessage: which element is at a point, where
 * the commented elements are now, how tall the document is.
 */
(() => {
  if (window.__taste || window.parent === window) return;
  window.__taste = true;

  const post = (msg) => parent.postMessage({ taste: 1, frame: window.name, ...msg }, '*');
  const clean = (s) => (s || '').trim().replace(/\s+/g, ' ');

  const textOf = (el) => clean(el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('placeholder') || el.value || '').slice(0, 80);

  /** A selector that finds this element again: an id when there is one, a short structural path otherwise. */
  function cssPath(el) {
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && node !== document.documentElement; node = node.parentElement) {
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id) && document.querySelectorAll('#' + node.id).length === 1) {
        parts.unshift('#' + node.id);
        break;
      }
      const tag = node.tagName.toLowerCase();
      if (tag === 'body') {
        parts.unshift('body');
        break;
      }
      const same = node.parentElement ? [...node.parentElement.children].filter((c) => c.tagName === node.tagName) : [];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
    }
    return parts.join(' > ');
  }

  const SKIP = /^(Fragment|Suspense|Provider|Consumer|Context|ForwardRef|Memo|Root|App|Layout|Screen|Router|ErrorBoundary|Inner|Outer|Slot)/;

  /** The React components this element was rendered by, nearest first. Names survive in development builds. */
  function components(el) {
    let node = el;
    let key;
    while (node && !(key = Object.keys(node).find((k) => k.startsWith('__reactFiber$')))) node = node.parentElement;
    if (!node) return undefined;
    const names = [];
    for (let f = node[key]; f && names.length < 3; f = f.return) {
      const t = f.type;
      const name = t && typeof t !== 'string' && (t.displayName || t.name);
      if (name && /^[A-Z]/.test(name) && name.length > 2 && !SKIP.test(name) && !names.includes(name)) names.push(name);
    }
    return names.length ? names.join(' < ') : undefined;
  }

  function anchorFor(el) {
    const line = el.closest('[data-tl]');
    const layer = el.closest('[layer-name], [data-layer]');
    const cls = typeof el.className === 'string' ? clean(el.className).slice(0, 140) : '';
    const a = { selector: cssPath(el), tag: el.tagName.toLowerCase() };
    if (el.id) a.id = el.id;
    if (cls) a.classes = cls;
    const text = textOf(el);
    if (text) a.text = text;
    if (line) a.line = +line.getAttribute('data-tl');
    if (layer) a.layer = layer.getAttribute('layer-name') || layer.getAttribute('data-layer');
    const comp = components(el);
    if (comp) a.component = comp;
    const test = el.closest('[data-testid]');
    if (test) a.testid = test.getAttribute('data-testid');
    return a;
  }

  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
  };

  /** Finds a commented element again after the screen was edited: same selector and text, then same text, then same selector. */
  function find(a) {
    if (!a || !a.tag) return null;
    let bySelector = null;
    try {
      bySelector = a.selector ? document.querySelector(a.selector) : null;
    } catch {}
    if (bySelector && (!a.text || textOf(bySelector) === a.text)) return bySelector;
    if (a.text) for (const el of document.getElementsByTagName(a.tag)) if (textOf(el) === a.text) return el;
    return bySelector;
  }

  const STYLE = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'background-color', 'padding', 'margin', 'gap', 'border-radius', 'border', 'box-shadow', 'display', 'opacity'];
  function styles(el) {
    const cs = getComputedStyle(el);
    const out = {};
    for (const p of STYLE) {
      const v = cs.getPropertyValue(p);
      if (v && !/^(none|normal|0px|auto|rgba\(0, 0, 0, 0\)|1|0px none .*)$/.test(v)) out[p] = v;
    }
    return out;
  }

  const height = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);

  let last = 0;
  let queued = false;
  /** Tells the canvas the layout may have moved, at most a few times a second. */
  function layout() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      last = Date.now();
      post({ t: 'layout', height: height(), title: document.title });
    }, Math.max(60, 260 - (Date.now() - last)));
  }

  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data || !e.data.taste) return;
    const m = e.data;
    if (m.t === 'hit') {
      let el = document.elementFromPoint(m.x, m.y);
      if (el && (el === document.documentElement || el === document.body)) el = null;
      post({ t: 'hit', rid: m.rid, anchor: el ? anchorFor(el) : null, rect: el ? rectOf(el) : null, styles: el && m.styles ? styles(el) : undefined });
    } else if (m.t === 'rects') {
      const rects = {};
      for (const { id, anchor } of m.list) {
        const el = find(anchor);
        rects[id] = el ? rectOf(el) : null;
      }
      post({ t: 'rects', rects });
    } else if (m.t === 'tokens') {
      const link = document.querySelector('link[data-taste-tokens]');
      if (link) link.href = '/tokens.css?v=' + m.v;
    }
  });

  addEventListener('keydown', (e) => e.key === 'Escape' && post({ t: 'escape' }));
  addEventListener('resize', layout);
  addEventListener('scroll', layout, true);

  function start() {
    post({ t: 'ready', height: height(), title: document.title });
    new MutationObserver(layout).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    addEventListener('load', layout);
  }
  if (document.body) start();
  else addEventListener('DOMContentLoaded', start);
})();
