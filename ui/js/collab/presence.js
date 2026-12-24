import { h, toast } from '../dom.js';
import { S, emit, item, on, setPage } from '../store.js';
import { cam, fit, toWorld, viewRect } from '../canvas/camera.js';
import { me } from '../cloud.js';
import { guide } from '../agent/at-work.js';

/**
 * The other people in a shared project, live: their pointers on the page you
 * are on, what they selected, and their view, to follow them. An agent at work
 * is followed the same way, to the screen it is on (agent/at-work.js). One WebSocket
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
let beat = 0;
let heard = 0;
let steady = 0;
let away = 0;
let asleep = false;
let wentTo = ''; // the screen of the agent you follow; empty when you follow a person

// The room answers a ping without waking up, so an open canvas costs the relay
// nothing while nobody moves, and no proxy on the way closes it for being quiet.
const PING = 25000;
const LOST = 40000; // no word for this long: the socket is dead, whatever it says
const AWAY = 120000; // a tab hidden for this long leaves the room until it is looked at again
const STEADY = 30000; // a connection that lasted this long was a good one
const SPENT = 4009; // the links used up their day (cloud/src/peers.js)

const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
/** Where you are and what you picked matter only while someone else is here. */
const tell = (m) => P.peers.size && send(m);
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
  const person = !!P.following && !wentTo;
  const active = !!(ws || url || P.peers.size || P.live || person);
  clearTimeout(again);
  clearTimeout(away);
  asleep = false;
  url = null;
  connectedOnce = false;
  const old = ws;
  ws = null;
  old?.close();
  P.peers.clear();
  P.live = false;
  if (person) P.following = null;
  if (!active) return;
  draw();
  emit('peers');
}

/** Keeps the socket awake, and gives up on one that stopped answering. */
function pulse(sock) {
  clearInterval(beat);
  heard = Date.now();
  beat = setInterval(() => {
    if (ws !== sock) return clearInterval(beat);
    if (Date.now() - heard > LOST) return drop(sock);
    if (sock.readyState === 1) sock.send('ping');
  }, PING);
}

/** Lets go of a socket without waiting for its goodbye, which a dead one never says. */
function drop(sock, code = 0) {
  sock.close();
  if (ws === sock) sock.onclose({ code, reason: '' });
}

function dial() {
  clearTimeout(again);
  if (!url || ws) return;
  if (document.hidden && connectedOnce) return void (asleep = true);
  asleep = false;
  const sock = new WebSocket(url);
  ws = sock;
  sock.onopen = () => {
    clearTimeout(steady);
    steady = setTimeout(() => ws === sock && (retry = 0), STEADY);
    pulse(sock);
    P.live = true;
    // Reload on reconnects (not initial boot, which already fetched /api/state).
    if (connectedOnce) onEvent?.({ type: 'change' });
    connectedOnce = true;
    hello();
  };
  sock.onmessage = (e) => {
    heard = Date.now();
    if (e.data === 'pong') return;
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
      if (onEvent) onEvent({ type: 'agent', agent: m.agent || null });
      show();
    } else if (m.t === 'peers') {
      const old = P.peers;
      // A room that slept forgot where everyone was (`page` is null): what we last heard still holds.
      const merge = (was, p) => (was && p.page == null ? { ...p, page: was.page, x: was.x, y: was.y, sel: was.sel, view: was.view } : { ...was, ...p });
      P.peers = new Map(m.peers.filter((p) => p.id !== P.id).map((p) => [p.id, merge(old.get(p.id), p)]));
      for (const p of P.peers.values()) if (!old.has(p.id) && p.name) toast(`${p.name} joined`);
      if (P.following && !leader()) follow(null);
      // Someone who just came does not know yet where you are.
      if ([...P.peers.keys()].some((id) => !old.has(id))) show();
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
    clearInterval(beat);
    clearTimeout(steady);
    P.live = false;
    P.peers.clear();
    draw();
    emit('peers');
    if (e.code === 4001) return toast(e.reason || 'This link was turned off.', { error: true });
    if (e.code === SPENT) {
      toast(e.reason || 'This project’s links reached what they may use in a day.', { error: true });
      return void (again = setTimeout(dial, 15 * 60000));
    }
    if (asleep) return;
    // Later each time, and never all at once: many canvases lose a relay together.
    again = setTimeout(dial, Math.min(60000, 1000 * 2 ** Math.min(retry++, 6)) * (0.75 + Math.random() / 2));
  };
}

/** A tab nobody looks at leaves the room after a while, and is back the moment it is seen. */
document.addEventListener('visibilitychange', () => {
  clearTimeout(away);
  if (document.hidden) {
    if (ws) away = setTimeout(() => ws && ((asleep = true), drop(ws)), AWAY);
  } else if (asleep) dial();
  // Back from a sleeping laptop: a socket that says nothing within seconds is gone.
  else if (ws?.readyState === 1 && Date.now() - heard > PING) {
    const sock = ws;
    const since = Date.now();
    sock.send('ping');
    setTimeout(() => ws === sock && heard < since && drop(sock), 5000);
  }
});

/** Your view and selection, for the others here. */
function show() {
  tellView();
  tell({ t: 'sel', page: S.page, sel: S.sel });
}

export const hello = () => send({ t: 'hello', ...me() });
const tellView = throttle(() => tell({ t: 'view', view: { page: S.page, ...viewRect() } }), 150);
const tellMove = throttle((x, y) => tell({ t: 'move', page: S.page, x, y }), 50);

/** Who you follow: a person here, or an agent at work. */
const leader = (id = P.following) => (id ? P.peers.get(id) || guide(id) : null);

/** Follows someone's view until you move the camera yourself; null stops. */
export function follow(id) {
  const p = leader(id);
  P.following = p ? id : null;
  wentTo = '';
  stage?.classList.toggle('is-following', !!P.following);
  stage?.style.setProperty('--follow', p?.color || 'transparent');
  if (p) go(p);
  draw();
  emit('peers');
}

/** The agent you follow went to another screen, or is done. */
function trail() {
  if (!wentTo || !P.following) return;
  const p = leader();
  if (!p) return follow(null);
  go(p);
  draw();
}

function go(p) {
  const v = p.view;
  if (!v) return;
  if (p.agent) {
    if (p.at === wentTo) return;
    wentTo = p.at;
    const away = v.page !== S.page;
    if (away) setPage(v.page);
    return fit(v, { max: 1, animate: !away });
  }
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
  const p = leader();
  const nextFollow = p ? `${p.id}:${p.name}:${p.color}` : '';
  if (nextFollow !== followKey) {
    followEl?.remove();
    followEl = null;
    followKey = nextFollow;
    if (p) {
      followEl = h('div.follow-note', { style: `--c: ${p.color}` }, `Following ${p.name}`, p.agent ? h('span.follow-step') : null, h('button', { onclick: () => follow(null), title: 'Stop following  Esc' }, 'Stop'));
      layer.append(followEl);
    }
  }
  const step = p?.agent && followEl?.querySelector('.follow-step');
  if (step && step.textContent !== p.step) step.textContent = p.step;
}

export function initPresence(stageEl) {
  stage = stageEl;
  layer = h('div.peers', { 'aria-hidden': 'true' });
  stage.append(layer);
  stage.addEventListener('pointermove', (e) => {
    if (!P.live || !P.peers.size) return;
    const w = toWorld(e.clientX, e.clientY);
    tellMove(Math.round(w.x), Math.round(w.y));
  });
  stage.addEventListener('pointerleave', () => P.live && tell({ t: 'gone' }));
  // Moving the camera yourself stops following.
  for (const ev of ['wheel', 'pointerdown']) stage.addEventListener(ev, (e) => P.following && !e.target.closest('.follow-note') && follow(null), { passive: true });
  addEventListener('keydown', (e) => e.key === 'Escape' && P.following && follow(null));
  on('camera', () => {
    draw();
    if (P.live && !P.peers.has(P.following)) tellView();
  });
  on('page state', () => {
    draw();
    if (P.live) tellView();
  });
  on('state agent agent-step tasks task-step working', trail);
  on('sel page', () => P.live && tell({ t: 'sel', page: S.page, sel: S.sel }));
}
