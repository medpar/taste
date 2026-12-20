/**
 * The people in a room, over hibernating WebSockets: who is here, where their
 * pointer is, what they selected and what they look at, so everyone can see
 * everyone and follow someone. The owner's Taste connects here too, as the
 * "host": it hears which files people changed, and sends what its agent is
 * doing.
 */

const COLORS = ['#e5484d', '#f76b15', '#ffb224', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];
const clean = (s, n = 40) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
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
    const [client, server] = Object.values(new WebSocketPair());
    const me = { id: crypto.randomUUID().slice(0, 8), role, host, name: '', color: '', pic: null, user: user ? { name: user.name, color: user.color, pic: user.pic } : null };
    this.state.acceptWebSocket(server, [host ? 'host' : 'peer', role]);
    server.serializeAttachment(me);
    this.live.set(server, { page: null, x: null, y: null, sel: [], view: null });
    const t = this.room.taste;
    send(server, { t: 'welcome', id: me.id, role, peers: this.list(), working: t ? [...t.working.keys()] : [] });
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

  toOwner(m) {
    for (const ws of this.state.getWebSockets('host')) send(ws, m);
  }

  peersChanged(except) {
    this.broadcast({ t: 'peers', peers: this.list(except) }, undefined);
  }

  message(ws, data) {
    let m;
    try {
      m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
    } catch {
      return;
    }
    const me = ws.deserializeAttachment();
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
    this.broadcast(m.evt);
  }

  closed(ws) {
    this.live.delete(ws);
    try {
      ws.close(1000, 'bye');
    } catch {}
    this.peersChanged(ws);
  }

  /** Closes the sockets of links that were turned off. */
  letGo(roles) {
    for (const role of roles) for (const ws of this.state.getWebSockets(role)) {
      try {
        ws.close(4001, 'This link was turned off.');
      } catch {}
    }
  }
}
