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
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id) && document.querySelectorAll('#' + (window.CSS?.escape ? CSS.escape(node.id) : node.id)).length === 1) {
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
    if (line) a.line = parseInt(line.getAttribute('data-tl'), 10);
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

  const STYLE = ['display', 'position', 'top', 'left', 'rotate', 'transform', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'flex', 'width', 'height', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin', 'overflow', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-decoration-line', 'text-transform', 'color', 'background-color', 'background-image', 'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'outline', 'box-shadow', 'filter', 'backdrop-filter', 'opacity', 'mix-blend-mode', 'visibility', 'background-size', 'background-repeat', 'background-clip', '-webkit-text-stroke-width', '-webkit-text-stroke-color', '-webkit-text-fill-color', 'text-shadow'];
  const QUIET = /^(none|normal|auto|rgba\(0, 0, 0, 0\)|0px none .*|start)$/;
  function styles(el) {
    const cs = getComputedStyle(el);
    const out = {};
    for (const p of STYLE) {
      const v = cs.getPropertyValue(p);
      if (v && (!QUIET.test(v) || p === 'display')) out[p] = v;
    }
    return out;
  }

  /* ---------- elements the canvas talks about, by number ---------- */

  const VERSION = (document.currentScript && document.currentScript.dataset.v) || '';
  const nodes = [];
  const ids = new WeakMap();
  const idOf = (el) => {
    if (!ids.has(el)) ids.set(el, nodes.push(el) - 1);
    return ids.get(el);
  };

  /** Where an element's own opening tag is in the screen file, if the file wrote it. */
  const srcOf = (el) => {
    const v = el.getAttribute && el.getAttribute('data-tl');
    if (!v) return null;
    const [line, at] = v.split(':').map(Number);
    return { line, at: Number.isFinite(at) ? at : null };
  };
  const ownText = (el) => el.children.length === 0 && !/^(input|textarea|select|img|svg|video|canvas|iframe)$/i.test(el.tagName) && clean(el.textContent).length > 0;

  /** All the canvas needs to show and edit one element. */
  function describe(el, withStyles) {
    const src = srcOf(el);
    return {
      i: idOf(el),
      anchor: anchorFor(el),
      rect: rectOf(el),
      styles: withStyles ? styles(el) : undefined,
      node: {
        src,
        version: VERSION,
        text: src && src.at != null && ownText(el) ? el.textContent : null,
        inline: el.getAttribute('style') || '',
        classes: typeof el.className === 'string' ? el.className : '',
        root: el.parentElement === document.body,
        locked: !!el.closest('[data-locked]'),
        lockedSelf: el.hasAttribute('data-locked'),
        hidden: getComputedStyle(el).visibility === 'hidden',
        abs: /absolute|fixed/.test(getComputedStyle(el).position),
        // A shader fill, drawn behind the element's content by shaders.js.
        shader: el.hasAttribute('data-shader') ? { name: el.getAttribute('data-shader'), colors: (el.getAttribute('data-colors') || '').split(',').map((c) => c.trim()).filter(Boolean), speed: el.getAttribute('data-speed'), scale: el.getAttribute('data-scale'), amount: el.getAttribute('data-amount') } : null,
        name: el.getAttribute('data-layer') || el.getAttribute('layer-name') || (components(el) || '').split(' < ')[0] || el.tagName.toLowerCase(),
        leaf: ownText(el) || VOID.test(el.tagName),
        prev: sib(el.previousElementSibling),
        next: sib(el.nextElementSibling),
        // The parent and the first and last of the siblings, for sending to the back or bringing to the front.
        parent: el.parentElement && el.parentElement !== document.body ? sib(el.parentElement) : null,
        first: sib(firstOf(el.parentElement)),
        last: sib(lastOf(el.parentElement)),
        kids: [...el.children].filter((c) => !SKIP_TAGS.test(c.tagName)).length,
        pflex: (() => {
          const ps = el.parentElement && getComputedStyle(el.parentElement);
          return ps && /flex/.test(ps.display) ? (/column/.test(ps.flexDirection) ? 'col' : 'row') : '';
        })(),
        // The parent's box, for the position fields and the dotted outline the canvas draws around it.
        prect: el.parentElement && el.parentElement !== document.body ? rectOf(el.parentElement) : null,
        component: components(el) || '',
      },
    };
  }

  const firstOf = (p) => (p ? [...p.children].find((c) => !SKIP_TAGS.test(c.tagName) && srcOf(c)) : null);
  const lastOf = (p) => (p ? [...p.children].reverse().find((c) => !SKIP_TAGS.test(c.tagName) && srcOf(c)) : null);
  const VOID = /^(AREA|BASE|BR|COL|EMBED|HR|IMG|INPUT|LINK|META|SOURCE|TRACK|WBR)$/;
  /** A sibling the canvas can swap with: where its tag is in the file. */
  function sib(el) {
    while (el && SKIP_TAGS.test(el.tagName)) el = el.previousElementSibling;
    const src = el && srcOf(el);
    return src && src.at != null ? { at: src.at, tag: el.tagName.toLowerCase() } : null;
  }

  /** Moves from an element to its neighbour in the layer tree, as Tab, Shift+Tab, Enter and Shift+Enter do. */
  function step(el, rel) {
    const usable = (n) => n && !SKIP_TAGS.test(n.tagName) && !/^taste-(frame-agent|marks)$/.test(n.id) && !n.hasAttribute('data-taste-paint');
    if (rel === 'parent') return el.parentElement;
    if (rel === 'child') return [...el.children].find(usable) || null;
    const list = [...el.parentElement.children].filter(usable);
    const i = list.indexOf(el);
    return list[(i + (rel === 'next' ? 1 : list.length - 1)) % list.length];
  }

  let tokenColorKey = '';
  let tokenColorMap = {};

  function resolveTokenColors(tokens) {
    const key = (tokens || []).join(',');
    if (key === tokenColorKey) return tokenColorMap;
    tokenColorKey = key;
    const byValue = {};
    if (tokens && tokens.length) {
      // Batch all token probes in one DOM write so the browser performs 1 style recalc instead of N.
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
      const probes = [];
      for (const name of tokens) {
        const p = document.createElement('i');
        p.style.color = `var(${name})`;
        wrap.append(p);
        probes.push([name, p]);
      }
      document.body.append(wrap);
      for (const [name, p] of probes) {
        if (!p.style.color) continue;
        const v = getComputedStyle(p).color;
        if (v) (byValue[v] = byValue[v] || []).push(name);
      }
      wrap.remove();
    }
    tokenColorMap = byValue;
    return byValue;
  }

  /** The colours used inside an element, most used first, with the tokens that hold each one. */
  function colors(el, tokens) {
    const byValue = resolveTokenColors(tokens);
    const counts = new Map();
    const add = (v) => v && !/rgba\(0, 0, 0, 0\)|transparent/.test(v) && counts.set(v, (counts.get(v) || 0) + 1);
    const all = [el, ...el.querySelectorAll('*')].slice(0, 800);
    for (const n of all) {
      const cs = getComputedStyle(n);
      if (ownText(n)) add(cs.color);
      add(cs.backgroundColor);
      if (parseFloat(cs.borderTopWidth) > 0) add(cs.borderTopColor);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value, count]) => ({ value, count, tokens: byValue[value] || [] }));
  }

  const SKIP_TAGS = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|HEAD|BR)$/;

  /** A compact layer tree of the document: names, kinds, a line of text, boxes. */
  function tree(max = 1500) {
    const out = [];
    const walk = (el, d) => {
      if (out.length >= max) return;
      for (const c of el.children) {
        if (out.length >= max) return;
        if (SKIP_TAGS.test(c.tagName) || /^taste-(frame-agent|marks)$/.test(c.id) || c.hasAttribute('data-taste-paint')) continue;
        const r = c.getBoundingClientRect();
        if (!r.width && !r.height && getComputedStyle(c).display === 'none') continue;
        const tag = c.tagName.toLowerCase();
        const layer = c.getAttribute('data-layer') || c.getAttribute('layer-name');
        const comp = layer ? null : components(c);
        const cls = typeof c.className === 'string' && c.className.trim() ? c.className.trim().split(/\s+/)[0] : '';
        const kind = /^(img|picture|video|canvas|svg)$/.test(tag) ? 'image' : ownText(c) ? 'text' : comp ? 'component' : 'box';
        const cs = kind === 'box' ? getComputedStyle(c) : null;
        const f = cs && /flex/.test(cs.display) ? (/column/.test(cs.flexDirection) ? 'col' : 'row') : cs && /grid/.test(cs.display) ? 'row' : '';
        const node = { i: idOf(c), d, n: layer || (comp ? comp.split(' < ')[0] : tag + (cls ? '.' + cls : '')), k: kind, f, t: kind === 'text' ? clean(c.textContent).slice(0, 48) : '', r: rectOf(c), s: !!srcOf(c) };
        if (c.hasAttribute('data-locked')) node.l = 1;
        if (getComputedStyle(c).visibility === 'hidden') node.h = 1;
        out.push(node);
        if (tag !== 'svg') walk(c, d + 1);
      }
    };
    if (document.body) walk(document.body, 0);
    return { nodes: out, truncated: out.length >= max };
  }

  /** Lets the person retype an element's text in place. Enter keeps it, Escape puts it back. */
  function editText(el) {
    const before = el.textContent;
    el.contentEditable = 'plaintext-only';
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const finish = (keep) => {
      el.removeEventListener('keydown', key, true);
      el.removeEventListener('blur', blur);
      el.removeAttribute('contenteditable');
      const text = el.textContent;
      if (!keep) el.textContent = before;
      post({ t: 'edited', i: idOf(el), text: keep && text !== before ? text : null, src: srcOf(el), version: VERSION });
    };
    const key = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    };
    const blur = () => finish(true);
    el.addEventListener('keydown', key, true);
    el.addEventListener('blur', blur);
  }

  const height = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);

  const { still, motion, theme, retheme } = window.__tasteLook;
  const place = window.__tastePlace;

  let last = 0;
  let queued = false;
  let lastHeight = -1;
  let lastWidth = -1;
  let hasMarks = false;
  let lastRects = '';
  let scrollQueued = false;
  /** Tells the canvas the layout may have moved, at most a few times a second. */
  function layout() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      last = Date.now();
      still();
      retheme();
      const h = height();
      const w = document.documentElement.scrollWidth;
      if (h !== lastHeight || w !== lastWidth || hasMarks) {
        lastHeight = h;
        lastWidth = w;
        post({ t: 'layout', height: h, width: w, title: document.title });
      }
    }, Math.max(60, 260 - (Date.now() - last)));
  }
  function onScroll() {
    if (!hasMarks || scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      post({ t: 'layout', height: height(), title: document.title });
    });
  }

  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data || !e.data.taste) return;
    const m = e.data;
    if (m.t === 'hit') {
      let el = document.elementFromPoint(m.x, m.y);
      if (el && (el === document.documentElement || el === document.body)) el = null;
      // A click with a mode picks as design tools do; a locked element answers that it is locked.
      if (el && m.mode) {
        // A locked element is passed over, as in Paper: the click goes to what holds it.
        const lock = !m.locks && place.locked(el);
        if (lock) el = lock.parentElement && lock.parentElement !== document.body && !place.locked(lock.parentElement) ? lock.parentElement : null;
        if (!el) return post({ t: 'hit', rid: m.rid, anchor: null, locked: true });
        el = place.pick(el, m.mode, m.from != null ? nodes[m.from] : null);
        if (lock && el && lock.contains(el)) el = lock.parentElement;
      }
      post(el ? { t: 'hit', rid: m.rid, ...describe(el, m.styles) } : { t: 'hit', rid: m.rid, anchor: null });
    } else if (m.t === 'drop') {
      const d = place.drop(m.x, m.y, (m.drag || []).map((i) => nodes[i]).filter(Boolean));
      const src = d && srcOf(d.ref);
      post({ t: 'hit', rid: m.rid, drop: d && src && src.at != null ? { at: src.at, tag: d.ref.tagName.toLowerCase(), where: d.where, line: d.line.map(Math.round), box: d.box.map(Math.round) } : null });
    } else if (m.t === 'within') {
      post({ t: 'hit', rid: m.rid, many: place.within(m.rect, m.from != null ? nodes[m.from] : null).slice(0, 200).map((el) => describe(el, true)) });
    } else if (m.t === 'many') {
      // Several elements at once, for a selection of them: by number, or by place in the file after an edit.
      const list = (m.list || []).map((q) => (q.i != null ? nodes[q.i] : document.querySelector(`[data-tl$=":${q.at | 0}"]`)));
      post({ t: 'hit', rid: m.rid, many: list.map((el) => (el ? describe(el, true) : null)) });
    } else if (m.t === 'pick') {
      // By number (a layer), by place in the file (after an edit), or by anchor (a comment); then maybe a step to a neighbour.
      let el = m.i != null ? nodes[m.i] : m.at != null ? document.querySelector(`[data-tl$=":${m.at | 0}"]`) : find(m.anchor);
      if (el && m.parent) el = el.parentElement;
      if (el && m.rel) el = step(el, m.rel);
      if (el && (el === document.documentElement || el === document.body)) el = null;
      post(el ? { t: 'hit', rid: m.rid, ...describe(el, true) } : { t: 'hit', rid: m.rid, anchor: null });
    } else if (m.t === 'stack') {
      // Every layer under a point, front to back, for the list a right-click offers.
      const all = document.elementsFromPoint(m.x, m.y).filter((el) => el !== document.documentElement && el !== document.body && !SKIP_TAGS.test(el.tagName) && !/^taste-(frame-agent|marks)$/.test(el.id) && !el.hasAttribute('data-taste-paint'));
      post({ t: 'hit', rid: m.rid, stack: all.slice(0, 14).map((el) => ({ i: idOf(el), n: el.getAttribute('data-layer') || el.getAttribute('layer-name') || (ownText(el) ? clean(el.textContent).slice(0, 32) : '') || (components(el) || '').split(' < ')[0] || el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '') })) });
    } else if (m.t === 'matching') {
      // The elements built like this one: the same tag and classes, or the same component.
      const el = nodes[m.i];
      const key = (n) => `${n.tagName}|${typeof n.className === 'string' ? clean(n.className) : ''}|${n.getAttribute('data-component') || n.getAttribute('data-layer') || ''}`;
      const like = el ? [...document.getElementsByTagName(el.tagName)].filter((n) => key(n) === key(el) && !place.locked(n) && (key(el) !== `${el.tagName}||` || n.parentElement?.className === el.parentElement?.className)) : [];
      post({ t: 'hit', rid: m.rid, many: like.slice(0, 200).map((n) => describe(n, true)) });
    } else if (m.t === 'outer') {
      const el = nodes[m.i];
      const copy = el ? el.cloneNode(true) : null;
      if (copy) for (const n of [copy, ...copy.querySelectorAll('*')]) ['data-tl', 'contenteditable'].forEach((a) => n.removeAttribute(a));
      post({ t: 'hit', rid: m.rid, html: copy ? copy.outerHTML : null });
    } else if (m.t === 'colors') {
      const el = nodes[m.i];
      post({ t: 'hit', rid: m.rid, colors: el ? colors(el, m.tokens) : [] });
    } else if (m.t === 'mark') {
      // Outlines for a moment the elements inside element i that use a colour, drawn over the page, not on the elements.
      const el = nodes[m.i];
      if (!el) return;
      const uses = (n) => {
        const cs = getComputedStyle(n);
        return (ownText(n) && cs.color === m.value) || cs.backgroundColor === m.value || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor === m.value);
      };
      const layer = document.createElement('div');
      layer.id = 'taste-marks';
      layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2147483647';
      for (const n of [el, ...el.querySelectorAll('*')].filter(uses).slice(0, 200)) {
        const r = n.getBoundingClientRect();
        const box = document.createElement('div');
        box.style.cssText = `position:absolute;left:${r.left + scrollX - 1}px;top:${r.top + scrollY - 1}px;width:${r.width + 2}px;height:${r.height + 2}px;outline:2px solid #2f6bff;border-radius:2px`;
        layer.append(box);
      }
      document.getElementById('taste-marks')?.remove();
      document.body.append(layer);
      setTimeout(() => layer.remove(), 1400);
    } else if (m.t === 'tree') {
      post({ t: 'tree', rid: m.rid, ...tree() });
    } else if (m.t === 'style') {
      const el = nodes[m.i];
      if (el) for (const [k, v] of Object.entries(m.style)) v ? el.style.setProperty(k, v) : el.style.removeProperty(k);
    } else if (m.t === 'attrs') {
      const el = nodes[m.i];
      if (el) for (const [k, v] of Object.entries(m.attrs)) if (/^data-[\w-]+$/.test(k)) v == null ? el.removeAttribute(k) : el.setAttribute(k, v);
    } else if (m.t === 'edit') {
      const el = nodes[m.i];
      if (el && ownText(el)) editText(el);
    } else if (m.t === 'rects') {
      hasMarks = m.list.length > 0;
      const rects = {};
      for (const { id, anchor } of m.list) {
        const el = find(anchor);
        rects[id] = el ? rectOf(el) : null;
      }
      const sig = JSON.stringify(rects);
      if (sig === lastRects) return;
      lastRects = sig;
      post({ t: 'rects', rects });
    } else if (m.t === 'theme') {
      tokenColorKey = '';
      theme(m.scope);
    } else if (m.t === 'motion') {
      motion(!!m.on);
    } else if (m.t === 'tokens') {
      tokenColorKey = '';
      const link = document.querySelector('link[data-taste-tokens]');
      if (link) link.href = '/tokens.css?v=' + m.v;
    }
  });

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') post({ t: 'escape' });
    // ⌘+ ⌘− ⌘0 zoom the canvas, as they do outside the screen.
    else if ((e.metaKey || e.ctrlKey) && ['=', '+', '-', '0'].includes(e.key)) {
      e.preventDefault();
      post({ t: 'key', key: e.key });
    }
  });

  /** Whether a scroll at `el` has somewhere to go inside the page. */
  function room(el, dx, dy) {
    const top = document.scrollingElement || document.documentElement;
    for (let n = el instanceof Element ? el : top; n; n = n.parentElement) {
      const st = getComputedStyle(n);
      const y = n === top || /auto|scroll|overlay/.test(st.overflowY);
      const x = n === top || /auto|scroll|overlay/.test(st.overflowX);
      if (y && dy > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1) return true;
      if (y && dy < 0 && n.scrollTop > 0) return true;
      if (x && dx > 0 && n.scrollLeft + n.clientWidth < n.scrollWidth - 1) return true;
      if (x && dx < 0 && n.scrollLeft > 0) return true;
    }
    return false;
  }
  // Safari / Mac app trackpad pinch inside previewed screens.
  let gesturing = false;
  let gestureScale = 1;
  let gx = 0;
  let gy = 0;
  const endGesture = () => {
    gesturing = false;
    gestureScale = 1;
  };
  addEventListener('gesturestart', (e) => {
    e.preventDefault();
    gesturing = true;
    gestureScale = Number.isFinite(e.scale) && e.scale > 0 ? e.scale : 1;
    gx = e.clientX || innerWidth / 2;
    gy = e.clientY || innerHeight / 2;
  });
  addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (!Number.isFinite(e.scale) || e.scale <= 0 || !Number.isFinite(gestureScale) || gestureScale <= 0) return;
    if (e.clientX || e.clientY) {
      gx = e.clientX;
      gy = e.clientY;
    }
    post({ t: 'gesture', factor: e.scale / gestureScale, x: gx, y: gy });
    gestureScale = e.scale;
  });
  addEventListener('gestureend', endGesture);
  addEventListener('gesturecancel', endGesture);
  // In preview, what the page cannot use goes back to the canvas: a pinch or
  // ⌘-scroll zooms it, and a scroll the page has no room for moves it.
  addEventListener(
    'wheel',
    (e) => {
      const zoom = e.ctrlKey || e.metaKey;
      if (zoom) {
        e.preventDefault();
        if (gesturing && e.ctrlKey && !e.metaKey) return;
      } else if (room(e.target, e.deltaX, e.deltaY)) return;
      post({ t: 'wheel', zoom, x: e.clientX, y: e.clientY, dx: e.deltaX, dy: e.deltaY, deltaMode: e.deltaMode });
    },
    { passive: false },
  );
  addEventListener('resize', layout);
  addEventListener('scroll', onScroll, true);

  function start() {
    still();
    lastHeight = height();
    post({ t: 'ready', height: lastHeight, title: document.title });
    new MutationObserver(layout).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    addEventListener('load', layout);
  }
  if (document.body) start();
  else addEventListener('DOMContentLoaded', start);
})();
