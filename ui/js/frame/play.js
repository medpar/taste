/**
 * Runs inside every screen and wakes only in the player (/play), which asks
 * with {t:'play'}. It makes a design behave like the site it shows: a link to
 * another screen opens it, a button or menu item named like a screen opens
 * that screen, tabs and nav items take the selection, switches flip, forms
 * submit without leaving, and errors and broken images are reported. A click
 * that does nothing outlines what can be clicked, as Figma does.
 */
(() => {
  if (window.__tastePlay || window.parent === window) return;
  window.__tastePlay = true;

  const post = (msg) => parent.postMessage({ taste: 1, frame: window.name, ...msg }, '*');
  let on = false;
  let screens = []; // [{id, title, page, w}] of the whole project
  let here = null; // this screen's id
  let draft = false; // a draft served at /frame/, not a live app
  let hints = false;
  const { fileOf, labelOf, handles, groupOf, choose, flip, openClose } = window.__tasteRules;
  const screenFor = (label) => window.__tasteRules.screenFor(label, screens, here);

  // Errors are kept from the first moment, then sent once the player listens.
  const early = [];
  const told = new Set();
  const report = (e) => {
    if (told.has(e.message) || told.size > 50) return;
    told.add(e.message);
    on ? post({ t: 'error', ...e }) : early.push(e);
  };
  addEventListener(
    'error',
    (ev) => {
      const el = ev.target;
      if (el && el !== window && el.tagName) report({ message: `Could not load ${el.tagName.toLowerCase()} ${el.currentSrc || el.src || el.href || ''}`.trim(), kind: 'resource' });
      else report({ message: ev.message, source: ev.filename, line: ev.lineno });
    },
    true,
  );
  addEventListener('unhandledrejection', (ev) => report({ message: String(ev.reason?.message || ev.reason) }));
  const consoleError = console.error;
  console.error = function (...a) {
    report({ message: a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ').slice(0, 400), kind: 'console' });
    return consoleError.apply(this, a);
  };

  /** Where a link goes: another screen, a missing page, a site elsewhere, or somewhere the browser handles itself. */
  function linkTarget(a) {
    const raw = (a.getAttribute('href') || '').trim();
    if (!raw || raw === '#' || raw === '#!' || /^javascript:/i.test(raw)) return null;
    const u = new URL(a.href, location.href);
    if (!/^https?:$/.test(u.protocol)) return { native: true };
    if (u.origin === location.origin && u.pathname === location.pathname && u.search === location.search) return { native: true };
    if (u.origin !== location.origin) return { url: u.href };
    if (!draft) return { native: true };
    const m = /\/frame\/(.+)$/.exec(u.pathname);
    const id = m && decodeURIComponent(m[1]);
    const exact = id && screens.find((s) => s.id === id);
    if (exact) return { id: exact.id };
    const guess = screenFor(u.pathname.split('/').filter(Boolean).pop() || 'home');
    return guess ? { id: guess.id } : { missing: u.pathname };
  }

  const CLICKY =
    'a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=radio],summary,label,input,select,textarea,[onclick],[data-goto],[data-open],[data-toggle],[data-close],[data-back]';
  const NATIVE = 'input,select,textarea,label,summary,option,[contenteditable],[popovertarget],[commandfor]';
  const OURS = '#taste-hotspots, #taste-marks, [data-taste-paint], #taste-shader-css';
  const usable = (el) => el && el !== document.body && el !== document.documentElement && !el.closest(OURS);
  const pointer = (el) => el && el !== document.body && getComputedStyle(el).cursor === 'pointer';

  /** The element a click on `el` means: a link, a button, or the outermost thing that shows a hand. */
  function clickable(el) {
    const hit = el.closest(CLICKY);
    if (hit) return hit;
    for (let n = el; usable(n); n = n.parentElement) {
      if (!pointer(n)) continue;
      while (pointer(n.parentElement)) n = n.parentElement;
      return n;
    }
    return null;
  }

  const go = (to, el) => post({ t: 'go', ...to, label: el ? labelOf(el).slice(0, 60) : '', y: scrollY });

  // Watches the page during a click, to tell whether the page's own code changed anything.
  const watch = new MutationObserver(() => {});
  addEventListener('pointerdown', () => on && watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }), true);

  addEventListener('click', (e) => {
    if (!on || e.button !== 0 || e.metaKey || e.ctrlKey) return;
    const changed = watch.takeRecords().some((r) => !(r.target.closest ? r.target.closest(OURS) : r.target.parentElement?.closest(OURS)));
    watch.disconnect();
    const el = e.target instanceof Element ? e.target : e.target.parentElement;
    if (!usable(el)) return dead(null);
    const c = clickable(el);
    const a = el.closest('a[href]');
    if (a) {
      const to = linkTarget(a);
      if (to?.native) return;
      if (to && !e.defaultPrevented) {
        e.preventDefault();
        return go(to, a);
      }
    }
    if (e.defaultPrevented || changed || (c && handles(el, c))) return;
    if (c?.closest('[data-back]')) return go({ back: true }, c);
    const named = c?.closest('[data-goto]');
    if (named) {
      e.preventDefault();
      const v = named.getAttribute('data-goto');
      const s = screens.find((x) => x.id === v || fileOf(x.id) === v) || screenFor(v);
      return go(s ? { id: s.id } : { missing: v }, named);
    }
    if (c && openClose(c)) return e.preventDefault();
    if (!c || c.closest(NATIVE) || c.closest('details')) return c ? undefined : dead(null);
    const label = labelOf(c);
    const s = label && screenFor(label);
    const group = groupOf(c);
    if (s && s.id !== here) {
      e.preventDefault();
      if (group) choose(group);
      return go({ id: s.id }, c);
    }
    if (a) e.preventDefault();
    if (group) {
      choose(group);
      if (!s && (a || c.closest('nav,[role=navigation],aside'))) post({ t: 'note', text: `No screen for “${label.slice(0, 40)}” yet` });
      return;
    }
    if (flip(c) || s) return;
    dead(c);
  });

  /** A click that did nothing: outline what can be clicked, and say which button leads nowhere. */
  function dead(c) {
    post({ t: 'dead', label: c ? labelOf(c).slice(0, 60) : null });
    if (!hints) drawHints(true);
  }

  addEventListener('submit', (e) => {
    if (!on || e.defaultPrevented) return;
    e.preventDefault();
    const f = e.target;
    const raw = f.getAttribute('action');
    const s = raw && (screens.find((x) => new URL(raw, location.href).pathname.endsWith('/frame/' + x.id)) || screenFor(raw));
    if (s) return go({ id: s.id }, f);
    post({ t: 'note', text: 'Form sent. The preview stays on this screen.' });
  });

  /** Everything that answers a click, each as a screen it opens, an action, or nothing. */
  function survey() {
    const out = [];
    const seen = new Set();
    const list = [...document.querySelectorAll(CLICKY)];
    let n = 0;
    for (const el of document.body.querySelectorAll('div,li,span,article,section,tr,td,img,svg')) {
      if (++n > 4000 || list.length > 1500) break;
      if (el.childElementCount < 40 && pointer(el) && !pointer(el.parentElement) && !el.closest(CLICKY)) list.push(el);
    }
    for (const el of list) {
      if (seen.has(el) || el.closest(OURS) || (el.parentElement && seen.has(el.parentElement.closest(CLICKY)))) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      let kind = 'act';
      let id = null;
      if (el.matches('a[href]')) {
        const to = linkTarget(el);
        if (to?.id) [kind, id] = ['go', to.id];
        else if (to?.url || to?.native) kind = 'go';
        else if (to?.missing) kind = 'dead';
      }
      if (kind === 'act' && !el.closest(NATIVE) && !handles(el) && !el.closest('[data-open],[data-toggle],[data-close],[data-back],[role=switch],[aria-pressed],[aria-expanded],details')) {
        const g = el.getAttribute('data-goto');
        const s = g ? screens.find((x) => x.id === g || fileOf(x.id) === g) || screenFor(g) : screenFor(labelOf(el));
        if (s && s.id !== here) [kind, id] = ['go', s.id];
        else if (!(s && s.id === here) && !groupOf(el) && draft) kind = 'dead';
      }
      out.push({ el, r, kind, id });
    }
    return out;
  }

  let layer = null;
  /** Draws the hotspots over the page: blue for what opens a screen, grey for actions, amber dashed for what does nothing. */
  function drawHints(flash) {
    layer?.remove();
    const all = survey();
    layer = document.createElement('div');
    layer.id = 'taste-hotspots';
    layer.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483646;transition:opacity 400ms ease;opacity:1`;
    const color = { go: '47,107,255', act: '120,128,140', dead: '217,119,6' };
    for (const { r, kind } of all) {
      const b = document.createElement('div');
      const c = color[kind];
      b.style.cssText = `position:absolute;left:${r.left + scrollX - 2}px;top:${r.top + scrollY - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;border-radius:4px;background:rgba(${c},.12);outline:1.5px ${kind === 'dead' ? 'dashed' : 'solid'} rgba(${c},.85)`;
      layer.append(b);
    }
    document.documentElement.append(layer);
    if (flash) {
      const l = layer;
      setTimeout(() => (l.style.opacity = '0'), 500);
      setTimeout(() => l.remove(), 950);
    }
    return all;
  }

  // What the player shows in its bar and loads ahead: the screens this one opens, and what leads nowhere.
  let surveyTimer = 0;
  function tell() {
    clearTimeout(surveyTimer);
    surveyTimer = setTimeout(() => {
      const all = hints ? drawHints(false) : survey();
      post({ t: 'links', go: [...new Set(all.filter((x) => x.id).map((x) => x.id))], dead: all.filter((x) => x.kind === 'dead').map((x) => labelOf(x.el).slice(0, 40) || x.el.tagName.toLowerCase()) });
    }, 300);
  }

  let atTimer = 0;
  const where = () => post({ t: 'nav', url: location.href, title: document.title, y: scrollY });
  addEventListener('scroll', () => on && (clearTimeout(atTimer), (atTimer = setTimeout(where, 150))), { passive: true });
  for (const k of ['pushState', 'replaceState']) {
    const f = history[k];
    history[k] = function (...a) {
      const r = f.apply(this, a);
      if (on) where();
      return r;
    };
  }
  addEventListener('popstate', () => on && where());
  addEventListener('hashchange', () => on && where());

  const open = () => {
    try {
      return !!document.querySelector('dialog[open], :popover-open');
    } catch {
      return !!document.querySelector('dialog[open]');
    }
  };

  // In the player, Escape closes what the page has open before it closes the preview; ⌘[ ⌘] go back and forward.
  addEventListener(
    'keydown',
    (e) => {
      if (!on) return;
      if (e.key === 'Escape' && open()) return e.stopImmediatePropagation();
      const mod = e.metaKey || e.ctrlKey;
      if ((mod && (e.key === '[' || e.key === ']')) || (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
        e.preventDefault();
        post({ t: 'key', key: e.key === '[' || e.key === 'ArrowLeft' ? 'back' : 'forward' });
      } else if (mod && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        post({ t: 'key', key: 'reload' });
      }
    },
    true,
  );

  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data?.taste) return;
    const m = e.data;
    if (m.t === 'play') {
      const was = on;
      on = !!m.on;
      screens = m.screens || screens;
      here = m.here ?? here;
      draft = /\/frame\//.test(location.pathname);
      if (!on) return layer?.remove();
      if (!was) {
        for (const x of early.splice(0)) post({ t: 'error', ...x });
        // Images that failed before this script ran (it loads at the end of the page).
        for (const img of document.images) if (img.complete && !img.naturalWidth && img.currentSrc) report({ message: `Could not load img ${img.currentSrc}`, kind: 'resource' });
        new MutationObserver((recs) => recs.some((r) => !(r.target.closest ? r.target.closest(OURS) : 0)) && tell()).observe(document.body, { subtree: true, childList: true, attributes: true });
        where();
      }
      tell();
    } else if (m.t === 'hints' && on) {
      hints = !!m.on;
      if (hints) drawHints(false);
      else layer?.remove();
    } else if (m.t === 'scroll' && on) {
      scrollTo({ left: m.x || 0, top: m.y || 0, behavior: 'instant' });
    } else if (m.t === 'history' && on) {
      m.go < 0 ? history.back() : history.forward();
    }
  });
  addEventListener('resize', () => on && hints && tell());
})();
