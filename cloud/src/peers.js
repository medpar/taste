import { Pace } from './meter.js';

/**
 * The people in a room, over hibernating WebSockets: who is here, where their
 * pointer is, what they selected and what they look at, so everyone can see
 * everyone and follow someone. The owner's Taste connects here too, as the
 * "host": it hears which files people changed, and sends what its agent is
 * doing.
 */

const COLORS = ['#e5484d', '#f76b15', '#ffb224', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];
const clean = (s, n = 40) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const PEERS = 60; // sockets of people at once in one room
const HOSTS = 6; // the owner's computers
const MESSAGE = 32 << 10; // the most one message from a person may weigh
const AGENT = 8 << 10; // what a socket can keep about the agents of its computer
/** Why a socket is closed for good, or for a while: the canvas reads the code (ui/js/collab/presence.js). */
export const FAST = 4008;
export const SPENT = 4009;
const PIC = /^\/a\/[a-z0-9]{12}\?v=\d+$/;
const send = (ws, m) => {
  try {
    ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  } catch {}
};

export class Peers {
  constructor(state, room) {
    this.state = state;
    this.room = room;
    // Ephemeral presence (cursor, viewport, selection) stays in RAM so 60Hz pointer moves
    // do not call ws.serializeAttachment() on every packet; identity persists across hibernation.
    this.live = new Map();
    this.paces = new Map();
  }

  /** Whether anyone looks at the project here now. */
  get watched() {
    return this.state.getWebSockets('peer').length > 0;
  }

  stateOf(ws) {
    let s = this.live.get(ws);
    if (!s) {
      const a = ws.deserializeAttachment() || {};
      s = { page: a.page ?? null, x: a.x ?? null, y: a.y ?? null, sel: a.sel || [], view: a.view ?? null };
      this.live.set(ws, s);
    }
    return s;
  }

  /** `user`, when the person signed in: their account's name, colour and picture, which they cannot change here. */
  accept(request, role, user) {
    if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket.', { status: 426 });
    const host = role === 'owner' && new URL(request.url).searchParams.get('host') === '1';
    if (host) {
      // One more computer than fits: the one that has been here longest goes, and connects again if it is alive.
      const hosts = this.state.getWebSockets('host');
      for (const old of hosts.slice(0, Math.max(0, hosts.length - HOSTS + 1))) this.shut(old, 1000, 'Too many computers of the owner.');
    } else if (this.state.getWebSockets('peer').length >= PEERS) return new Response('Too many people are in this project now.', { status: 429, headers: { 'retry-after': '60' } });
    const [client, server] = Object.values(new WebSocketPair());
    const me = { id: crypto.randomUUID().slice(0, 8), role, host, name: '', color: '', pic: null, user: user ? { name: user.name, color: user.color, pic: user.pic } : null };
    this.state.acceptWebSocket(server, [host ? 'host' : 'peer', role]);
    server.serializeAttachment(me);
    this.live.set(server, { page: null, x: null, y: null, sel: [], view: null });
    const t = this.room.taste;
    const agent = this.agent();
    const working = new Set([...(t ? t.working.keys() : []), ...(agent?.sessions || []).map((s) => s.screen).filter(Boolean)]);
    // A room that slept forgot which screens were being worked on.
    if (t) for (const id of working) if (!t.working.has(id)) t.working.set(id, Date.now());
    send(server, { t: 'welcome', id: me.id, role, peers: this.list(), working: [...working], agent });
    return new Response(null, { status: 101, webSocket: client });
  }

  list(except) {
    const out = [];
    for (const ws of this.state.getWebSockets('peer')) {
      if (ws === except) continue;
      const p = ws.deserializeAttachment();
      if (!p?.name) continue;
      const s = this.stateOf(ws);
      out.push({ id: p.id, name: p.name, color: p.color, pic: p.pic, role: p.role, page: s.page, x: s.x, y: s.y, sel: s.sel, view: s.view });
    }
    return out;
  }

  /** Taste's own events (change, working, agent…) to everyone looking. */
  broadcast(evt, except, onlyPage = null) {
    const line = JSON.stringify(evt);
    for (const ws of this.state.getWebSockets('peer')) {
      if (ws === except) continue;
      if (onlyPage) {
        const peerPage = this.live.get(ws)?.page;
        if (peerPage && peerPage !== onlyPage) continue;
      }
      send(ws, line);
    }
  }

  /**
   * Which agents work on the owner's computers. It is kept with their sockets,
   * so it outlives a room that slept and goes when they disconnect.
   */
  agent(except) {
    const all = this.state.getWebSockets('host').filter((ws) => ws !== except).map((ws) => ws.deserializeAttachment()?.agent).filter(Boolean);
    return all.length ? { ...all[0], sessions: all.flatMap((a) => a.sessions || []) } : null;
  }

  toOwner(m) {
    for (const ws of this.state.getWebSockets('host')) send(ws, m);
  }

  peersChanged(except) {
    this.broadcast({ t: 'peers', peers: this.list(except) }, undefined);
  }

  shut(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch {}
  }

  /** A person's message counts for the day, and may come only so fast and so big. */
  allowed(ws, me, data) {
    if (me.role === 'owner') return true;
    let pace = this.paces.get(ws);
    if (!pace) this.paces.set(ws, (pace = new Pace()));
    if (!pace.take() || (data.length ?? data.byteLength) > MESSAGE) return void this.shut(ws, FAST, 'Too much at once.');
    this.room.meter.add({ messages: 1 });
    if (this.room.meter.over) return void this.rest();
    return true;
  }

  /** The links used up their day: everyone but the owner is let go until it ends. */
  rest() {
    for (const ws of this.state.getWebSockets('peer')) if (ws.deserializeAttachment()?.role !== 'owner') this.shut(ws, SPENT, 'This project’s links reached what they may use in a day.');
  }

  message(ws, data) {
    const me = ws.deserializeAttachment();
    if (!me || (!me.host && !this.allowed(ws, me, data))) return;
    let m;
    try {
      m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (me.host) return this.fromHost(m, ws);
    if (m.t === 'hello') {
      me.name = clean(me.user?.name || m.name) || 'Guest';
      const color = me.user?.color || m.color;
      me.color = COLORS.includes(color) ? color : COLORS[[...me.name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
      // The owner's own canvas says who it is: its key is the owner's.
      me.pic = me.user ? me.user.pic : me.role === 'owner' && PIC.test(m.pic || '') ? m.pic : null;
      ws.serializeAttachment(me);
      return this.peersChanged();
    }
    if (!me.name) return;
    const s = this.stateOf(ws);
    if (m.t === 'move') {
      s.page = clean(m.page, 120);
      s.x = +m.x || 0;
      s.y = +m.y || 0;
      return this.broadcast({ t: 'move', id: me.id, page: s.page, x: s.x, y: s.y }, ws, s.page);
    }
    if (m.t === 'gone') {
      s.x = null;
      s.y = null;
      return this.broadcast({ t: 'move', id: me.id, page: s.page, x: null, y: null }, ws);
    }
    if (m.t === 'sel') {
      s.page = clean(m.page, 120);
      s.sel = (Array.isArray(m.sel) ? m.sel : []).slice(0, 50).map((x) => clean(x, 200));
      return this.broadcast({ t: 'sel', id: me.id, page: s.page, sel: s.sel }, ws);
    }
    if (m.t === 'view') {
      const v = m.view || {};
      s.page = clean(v.page, 120);
      s.view = { page: s.page, x: +v.x || 0, y: +v.y || 0, z: +v.z || 1, w: +v.w || 0, h: +v.h || 0 };
      return this.broadcast({ t: 'view', id: me.id, view: s.view }, ws);
    }
  }

  /** What the owner's agent is doing, shown to everyone as it is on the owner's canvas. */
  fromHost(m, ws) {
    if (m.t === 'put' || m.t === 'manifest') {
      let answer;
      try {
        answer = this.room.fromOwner(m);
      } catch (e) {
        answer = { t: 'ack', id: m.id, error: e.message };
      }
      return send(ws, answer);
    }
    if (m.t === 'name') return this.room.rename(m.name);
    if (m.t !== 'event' || !m.evt || !['working', 'agent', 'focus'].includes(m.evt.type)) return;
    const t = this.room.taste;
    if (t && m.evt.type === 'working') t.working = new Map((m.evt.ids || []).map((id) => [id, Date.now()]));
    if (m.evt.type === 'agent') {
      const { agent } = m.evt;
      const me = ws.deserializeAttachment();
      ws.serializeAttachment({ ...me, agent: agent && JSON.stringify(agent).length <= AGENT ? agent : null });
      return this.broadcast({ type: 'agent', agent: this.agent() });
    }
    this.broadcast(m.evt);
  }

  closed(ws) {
    if (ws.deserializeAttachment()?.agent) this.broadcast({ type: 'agent', agent: this.agent(ws) });
    this.live.delete(ws);
    this.paces.delete(ws);
    this.shut(ws, 1000, 'bye');
    this.peersChanged(ws);
  }

  /** Closes the sockets of links that were turned off. */
  letGo(roles) {
    for (const role of roles) for (const ws of this.state.getWebSockets(role)) this.shut(ws, 4001, 'This link was turned off.');
  }
}
