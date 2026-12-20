import { h, toast } from '../dom.js';
import { S, emit, item, on, setPage } from '../store.js';
import { cam, fit, toWorld, viewRect } from '../canvas/camera.js';
import { me } from '../cloud.js';

/**
 * The other people in a shared project, live: their pointers on the page you
 * are on, what they selected, and their view, to follow them. One WebSocket
 * to the room on the relay; in a shared copy it also brings the canvas's own
 * events (files changed, agent working), which go to `onEvent`.
 */

export const P = { id: null, peers: new Map(), following: null, live: false };

let ws = null;
let url = null;
let onEvent = null;
let retry = 0;
let again = 0;
let layer = null;
let stage = null;
let drawRaf = 0;
let connectedOnce = false;

const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
const throttle = (fn, ms) => {
  let last = 0;
  let timer = 0;
  let latest = null;
  return (...a) => {
    latest = a;
    const wait = last + ms - Date.now();
    if (wait <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      last = Date.now();
      return fn(...latest);
    }
    if (!timer) {
      timer = setTimeout(() => {
        timer = 0;
        last = Date.now();
        fn(...latest);
      }, wait);
    }
  };
};

const scheduleDraw = () => {
  if (!drawRaf) drawRaf = requestAnimationFrame(() => ((drawRaf = 0), draw()));
};

/** Joins the room at `where` (a ws:, http: or relative URL). */
export function joinRoom(where, handle = null) {
  const next = new URL(where, location.href);
  next.protocol = next.protocol.replace(/^http/, 'ws');
  if (url === next.href && ws) return;
  leaveRoom();
  url = next.href;
  onEvent = handle;
  dial();
}

export function leaveRoom() {
  const active = !!(ws || url || P.peers.size || P.live || P.following);
  clearTimeout(again);
  url = null;
  connectedOnce = false;
  const old = ws;
  ws = null;
  old?.close();
  P.peers.clear();
  P.live = false;
  P.following = null;
  if (!active) return;
  draw();
  emit('peers');
}

function dial() {
  if (!url) return;
  const sock = new WebSocket(url);
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    P.live = true;
    // Reload on reconnects (not initial boot, which already fetched /api/state).
    if (connectedOnce) onEvent?.({ type: 'change' });
    connectedOnce = true;
    hello();
    tellView();
    send({ t: 'sel', page: S.page, sel: S.sel });
  };
  sock.onmessage = (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.type) return onEvent?.(m);
    if (m.t === 'welcome') {
      P.id = m.id;
      P.peers = new Map(m.peers.map((p) => [p.id, p]));
      if (onEvent) onEvent({ type: 'working', ids: m.working || [] });
    } else if (m.t === 'peers') {
      const old = P.peers;
      P.peers = new Map(m.peers.filter((p) => p.id !== P.id).map((p) => [p.id, { ...old.get(p.id), ...p }]));
      for (const p of P.peers.values()) if (!old.has(p.id) && p.name) toast(`${p.name} joined`);
      if (P.following && !P.peers.has(P.following)) follow(null);
    } else {
      const p = P.peers.get(m.id);
      if (!p) return;
      if (m.t === 'move') Object.assign(p, { page: m.page, x: m.x, y: m.y });
      if (m.t === 'sel') Object.assign(p, { page: m.page, sel: m.sel });
      if (m.t === 'view') {
        p.view = m.view;
        if (P.following === p.id) go(p);
      }
    }
    scheduleDraw();
    if (m.t === 'welcome' || m.t === 'peers') emit('peers');
  };
  sock.onclose = (e) => {
    if (ws !== sock) return;
    ws = null;
    P.live = false;
    P.peers.clear();
    draw();
    emit('peers');
    if (e.code === 4001) return toast(e.reason || 'This link was turned off.', { error: true });
    again = setTimeout(dial, Math.min(30000, 1000 * 2 ** Math.min(retry++, 5)));
  };
}

export const hello = () => send({ t: 'hello', ...me() });
const tellView = throttle(() => send({ t: 'view', view: { page: S.page, ...viewRect() } }), 150);
const tellMove = throttle((x, y) => send({ t: 'move', page: S.page, x, y }), 50);

/** Follows someone's view until you move the camera yourself; null stops. */
export function follow(id) {
  P.following = id && P.peers.has(id) ? id : null;
  stage?.classList.toggle('is-following', !!P.following);
  const p = P.peers.get(P.following);
  stage?.style.setProperty('--follow', p?.color || 'transparent');
  if (p) go(p);
  else draw();
  emit('peers');
}

function go(p) {
  const v = p.view;
  if (!v) return;
  if (v.page && v.page !== S.page && S.pages.some((x) => x.slug === v.page)) setPage(v.page);
  fit({ x: v.x, y: v.y, w: v.w, h: v.h }, { pad: 0, max: 8, animate: false });
}

/* ---------- drawing them ---------- */

const ARROW = 'M1 1 L1 15 L5 11.5 L8 18 L10.5 17 L7.6 10.6 L13 10.6 Z';

const cursorEls = new Map(); // peer id -> {el, name, color}
const selEls = new Map(); // `${peerId}:${itemId}` -> {el, name, color}
let followEl = null;
let followKey = '';

function cursor(p) {
  const el = h('div.peer-cursor', { style: `--c: ${p.color}; left: 0; top: 0` });
  el.innerHTML = `<svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true"><path d="${ARROW}" fill="${p.color}" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  el.append(h('span.peer-name', {}, p.name));
  return el;
}

/** Pointers and selections of the people on this page, placed with the camera. */
export function draw() {
  if (!layer) return;
  if (!P.peers.size && !P.following) {
    if (cursorEls.size || selEls.size || followEl) {
      cursorEls.clear();
      selEls.clear();
      followEl = null;
      followKey = '';
      layer.replaceChildren();
    }
    return;
  }
  const seenCursors = new Set();
  const seenSels = new Set();
  for (const p of P.peers.values()) {
    if (p.page !== S.page || !p.name) continue;
    for (const id of p.sel || []) {
      const it = item(id);
      if (!it) continue;
      const sk = `${p.id}:${id}`;
      seenSels.add(sk);
      let entry = selEls.get(sk);
      if (!entry || entry.color !== p.color || entry.name !== p.name) {
        entry?.el.remove();
        const el = h('div.peer-sel', { style: `--c: ${p.color}; left: 0; top: 0` }, h('span.peer-tag', {}, p.name));
        entry = { el, name: p.name, color: p.color, w: -1, h: -1 };
        selEls.set(sk, entry);
        layer.append(el);
      }
      entry.el.style.transform = `translate3d(${it.x * cam.z + cam.x}px, ${it.y * cam.z + cam.y}px, 0)`;
      const w = it.w * cam.z;
      const hgt = it.h * cam.z;
      if (entry.w !== w) entry.el.style.width = `${(entry.w = w)}px`;
      if (entry.h !== hgt) entry.el.style.height = `${(entry.h = hgt)}px`;
    }
    if (p.x != null) {
      seenCursors.add(p.id);
      let entry = cursorEls.get(p.id);
      if (!entry || entry.color !== p.color || entry.name !== p.name) {
        entry?.el.remove();
        entry = { el: cursor(p), name: p.name, color: p.color };
        cursorEls.set(p.id, entry);
        layer.append(entry.el);
      }
      entry.el.style.transform = `translate3d(${p.x * cam.z + cam.x}px, ${p.y * cam.z + cam.y}px, 0)`;
    }
  }
  for (const [k, entry] of selEls) if (!seenSels.has(k)) (entry.el.remove(), selEls.delete(k));
  for (const [k, entry] of cursorEls) if (!seenCursors.has(k)) (entry.el.remove(), cursorEls.delete(k));
  const p = P.peers.get(P.following);
  const nextFollow = p ? `${p.id}:${p.name}:${p.color}` : '';
  if (nextFollow !== followKey) {
    followEl?.remove();
    followEl = null;
    followKey = nextFollow;
    if (p) {
      followEl = h('div.follow-note', { style: `--c: ${p.color}` }, `Following ${p.name}`, h('button', { onclick: () => follow(null), title: 'Stop following  Esc' }, 'Stop'));
      layer.append(followEl);
    }
  }
}

export function initPresence(stageEl) {
  stage = stageEl;
  layer = h('div.peers', { 'aria-hidden': 'true' });
  stage.append(layer);
  stage.addEventListener('pointermove', (e) => {
    if (!P.live) return;
    const w = toWorld(e.clientX, e.clientY);
    tellMove(Math.round(w.x), Math.round(w.y));
  });
  stage.addEventListener('pointerleave', () => P.live && send({ t: 'gone' }));
  // Moving the camera yourself stops following.
  for (const ev of ['wheel', 'pointerdown']) stage.addEventListener(ev, (e) => P.following && !e.target.closest('.follow-note') && follow(null), { passive: true });
  addEventListener('keydown', (e) => e.key === 'Escape' && P.following && follow(null));
  on('camera', () => {
    draw();
    if (P.live && !P.following) tellView();
  });
  on('page state', () => {
    draw();
    if (P.live) tellView();
  });
  on('sel page', () => P.live && send({ t: 'sel', page: S.page, sel: S.sel }));
}
