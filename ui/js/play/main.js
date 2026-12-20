import { h, toast } from '../dom.js';
import { mountBar } from './bar.js';
import { P, emit, here, on, screen, siblings } from './state.js';
import { SIZES, layout, mountViewport, viewBox } from './viewport.js';

/**
 * The player: a screen of the project as it would be in a browser, at real
 * size. Links and buttons go between screens (frame/play.js decides what a
 * click means), with history, Back and Forward; the window takes any width;
 * an agent's edit reloads the screen in place, with no flash. It runs inside
 * the canvas (P) and on its own in a browser tab, at /play?s=<screen>.
 */

const q = new URLSearchParams(location.search);
P.embed = q.get('embed') === '1';
P.size = SIZES.some((x) => x.key === q.get('size')) || q.get('size') === 'custom' ? q.get('size') : 'screen';
P.w = +q.get('w') || 0;
P.h = +q.get('h') || 0;
P.zoom = +q.get('zoom') > 0 ? +q.get('zoom') : 'fit';
P.hints = q.get('hints') === '1';
const SHARED = /^\/s\//.test(location.pathname);

let frame = null; // the iframe on show
let next = null; // the one loading behind it
let seq = 0;

let cachedScreens = [];
const send = (f, msg) => f?.contentWindow?.postMessage({ taste: 1, ...msg }, '*');
const screensFor = () => cachedScreens;

async function loadState() {
  const r = await fetch('api/state', { cache: 'no-store' });
  if (!r.ok) throw new Error(`The project did not load (${r.status}).`);
  const st = await r.json();
  P.project = st.project?.name || 'Taste';
  P.screens = st.pages.flatMap((p) =>
    p.items
      .filter((it) => /^(html|jsx|live)$/.test(it.kind) && it.src)
      .map((it) => ({ id: it.id, title: it.title, page: p.slug, pageTitle: p.title, w: it.w, h: it.h, src: it.src, kind: it.kind, variant: !!it.variantOf })),
  );
  cachedScreens = P.screens.map(({ id, title, page, w, variant }) => ({ id, title, page, w, variant }));
  emit('state');
}

/** Opens a screen: a new step in the history, or in place of the one on show. */
export function open(id, { replace = false, url } = {}) {
  const s = screen(id);
  if (!s) return toast('That screen is not in the project any more.', { error: true });
  const cur = here();
  if (cur) cur.y = P.y;
  const entry = { id, url: url || s.src, y: 0 };
  if (replace && cur) P.hist[P.at] = entry;
  else {
    P.hist.splice(P.at + 1);
    P.hist.push(entry);
    P.at = P.hist.length - 1;
    if (!P.embed && cur) history.pushState({ at: P.at }, '');
  }
  load(entry);
}

function clearTimers(f) {
  if (!f) return;
  clearTimeout(f._tLoad);
  clearTimeout(f._tMax);
}

/** Loads a step into a second iframe behind the first, and swaps them once it is ready, so nothing flashes. */
function load(entry) {
  clearTimers(next);
  next?.remove();
  const s = screen(entry.id);
  const f = h('iframe.pl-frame.is-next', { name: `play-${++seq}`, src: entry.url, 'aria-label': s?.title || 'Screen', allow: 'clipboard-read; clipboard-write; fullscreen; autoplay' });
  f._entry = entry;
  f._errors = [];
  next = f;
  viewBox().append(f);
  // A page without the frame script (a live app that blocks it) shows once it has loaded.
  f.addEventListener('load', () => (f._tLoad = setTimeout(() => show(f), 600)), { once: true });
  f._tMax = setTimeout(() => show(f), 5000);
  P.y = entry.y || 0;
  remember();
  emit('nav');
}

function show(f) {
  if (f !== next) return;
  clearTimers(f);
  next = null;
  const old = frame;
  frame = f;
  f.classList.remove('is-next');
  P.errors = f._errors;
  P.dead = [];
  if (old) {
    // The click that led here was in the old screen; keep the keys in the player once it goes.
    const had = document.activeElement === old;
    old.classList.add('is-leaving');
    setTimeout(() => {
      old.remove();
      if (had) document.getElementById('play').focus({ preventScroll: true });
    }, 180);
  }
  if (P.embed) parent.postMessage({ tastePlay: 1, t: 'at', id: f._entry.id }, location.origin);
  emit('nav');
  emit('errors');
}

/** Tells a screen it is in the player: the project's screens, which one it is, hotspots, motion, scroll. */
function wake(f) {
  send(f, { t: 'play', on: true, screens: screensFor(), here: f._entry.id });
  send(f, { t: 'motion', on: true });
  if (P.hints) send(f, { t: 'hints', on: true });
  if (f._entry.y) send(f, { t: 'scroll', y: f._entry.y });
}

export const back = () => P.at > 0 && (P.at--, load(P.hist[P.at]));
export const forward = () => P.at < P.hist.length - 1 && (P.at++, load(P.hist[P.at]));
export function reload() {
  const e = here();
  if (!e) return;
  e.y = P.y;
  load(e);
}
export function restart() {
  if (!P.start) return;
  P.hist = [];
  P.at = -1;
  open(P.start);
}
/** The next screen of the page (1) or the previous one (-1), as Figma steps through frames. */
export function step(d) {
  const list = siblings();
  const i = list.findIndex((x) => x.id === here()?.id);
  if (list.length > 1) open(list[(i + d + list.length) % list.length].id);
}
export function setHints(on) {
  P.hints = on;
  send(frame, { t: 'hints', on });
  remember();
  emit('hints');
}
export function close() {
  if (P.embed) parent.postMessage({ tastePlay: 1, t: 'close', id: here()?.id }, location.origin);
}

const prefetched = new Set();
/** The screens one click away load ahead, so the next click is instant. */
function prefetch(ids) {
  for (const id of ids.slice(0, 4)) {
    const src = screen(id)?.src;
    if (!src || prefetched.has(src) || prefetched.size >= 24) continue;
    prefetched.add(src);
    document.head.append(h('link', { rel: 'prefetch', href: src }));
  }
}

let lastNote = '';
let noteAt = 0;
function note(text) {
  if (text === lastNote && Date.now() - noteAt < 2500) return;
  [lastNote, noteAt] = [text, Date.now()];
  toast(text);
}

/** A click in the screen that means going somewhere: another screen, a site in a new tab, back. */
function follow(m) {
  if (m.back) return back();
  if (m.id) return open(m.id);
  if (m.url) {
    window.open(m.url, '_blank', 'noopener');
    return note(`${new URL(m.url).host} opened in a new tab`);
  }
  if (m.missing) note(`This link goes to ${m.missing}, which is not a screen in this project`);
}

addEventListener('message', (e) => {
  const m = e.data;
  if (!m?.taste) return;
  const f = [frame, next].find((x) => x && x.contentWindow === e.source);
  if (!f) return;
  if (m.t === 'ready') {
    wake(f);
    if (f === next) setTimeout(() => show(f), f._entry.y ? 60 : 0);
  } else if (m.t === 'go' && f === frame) {
    P.y = m.y ?? P.y;
    follow(m);
  } else if (m.t === 'dead' && f === frame && m.label) note(`“${m.label}” does nothing in this design yet`);
  else if (m.t === 'note' && f === frame) note(m.text);
  else if (m.t === 'error') {
    f._errors.push({ message: m.message, source: m.source, line: m.line, kind: m.kind });
    if (f === frame) emit('errors');
  } else if (m.t === 'links' && f === frame) {
    P.dead = m.dead || [];
    prefetch(m.go || []);
    emit('links');
  } else if (m.t === 'nav' && f === frame) {
    P.y = m.y || 0;
    P.url = m.url;
    emit('url');
  } else if (m.t === 'escape') close();
  else if (m.t === 'key') key(m.key);
});

/** Keys the player answers, from its own bar or forwarded by the screen. */
function key(k) {
  if (k === 'back') back();
  else if (k === 'forward') forward();
  else if (k === 'reload') reload();
  else if (k === '0') zoomTo(1);
  else if (k === '=' || k === '+' || k === '-') zoomTo(Math.min(2, Math.max(0.25, (P.shown?.z || 1) * (k === '-' ? 0.8 : 1.25))));
}
export function zoomTo(z) {
  P.zoom = z;
  layout();
  remember();
}
export function setSize(size, w = 0, h = 0) {
  Object.assign(P, { size, w, h });
  layout();
  remember();
}

/** The address of this view, kept current, so a reload or a copied link opens the same screen at the same size. */
function remember() {
  const e = here();
  const p = new URLSearchParams();
  if (e) p.set('s', e.id);
  if (P.size !== 'screen') p.set('size', P.size);
  if (P.size === 'custom') p.set('w', P.w), P.h && p.set('h', P.h);
  if (P.zoom !== 'fit') p.set('zoom', String(+P.zoom.toFixed(2)));
  if (P.hints) p.set('hints', '1');
  if (P.embed) p.set('embed', '1');
  history.replaceState(history.state, '', `?${p}`);
  document.title = `${screen(e?.id)?.title || 'Preview'} · ${P.project || 'Taste'}`;
}
on('sized', remember);

addEventListener('popstate', (e) => {
  const at = e.state?.at ?? 0;
  if (at === P.at || !P.hist[at]) return;
  P.at = at;
  load(P.hist[at]);
});

/** An agent's edit, or yours on the canvas, reloads the screen in place, scrolled where it was. */
function listen() {
  if (SHARED || !window.EventSource) return;
  const es = new EventSource('api/events');
  addEventListener('pagehide', () => es.close(), { once: true });
  let t = 0;
  es.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    const id = here()?.id;
    if (m.type === 'change') {
      clearTimeout(t);
      t = setTimeout(async () => {
        await loadState().catch(() => {});
        if (id && (m.frames === 'all' || m.tokens || (Array.isArray(m.frames) && m.frames.includes(id)))) reload();
      }, 150);
    } else if (m.type === 'working') {
      P.working = !!id && (m.ids || []).includes(id);
      emit('working');
    }
  };
}

async function start() {
  const root = document.getElementById('play');
  mountBar(root, { open, back, forward, reload, restart, step, close, setHints, setSize, zoomTo });
  mountViewport(root);
  try {
    await loadState();
  } catch (e) {
    return toast(e.message, { error: true });
  }
  const want = q.get('s');
  const first = screen(want) || P.screens.find((s) => !s.variant);
  if (!first) return toast('This project has no screens to preview yet.', { error: true });
  P.start = first.id;
  history.replaceState({ at: 0 }, '');
  open(first.id);
  listen();
  document.getElementById('play').focus();
}
start();
