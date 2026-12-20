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
  }

  /** `user`, when the person signed in: their account's name, colour and picture, which they cannot change here. */
  accept(request, role, user) {
    if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket.', { status: 426 });
    const host = role === 'owner' && new URL(request.url).searchParams.get('host') === '1';
    const [client, server] = Object.values(new WebSocketPair());
    const me = { id: crypto.randomUUID().slice(0, 8), role, host, name: '', color: '', pic: null, user: user ? { name: user.name, color: user.color, pic: user.pic } : null, page: null, x: null, y: null, sel: [], view: null };
    this.state.acceptWebSocket(server, [host ? 'host' : 'peer', role]);
    server.serializeAttachment(me);
    const t = this.room.taste;
    send(server, { t: 'welcome', id: me.id, role, peers: this.list(), working: t ? [...t.working.keys()] : [] });
    return new Response(null, { status: 101, webSocket: client });
  }

  list(except) {
    return this.state
      .getWebSockets('peer')
      .filter((ws) => ws !== except)
      .map((ws) => ws.deserializeAttachment())
      .filter((p) => p.name)
      .map(({ id, name, color, pic, role, page, x, y, sel, view }) => ({ id, name, color, pic, role, page, x, y, sel, view }));
  }

  /** Taste's own events (change, working, agent…) to everyone looking. */
  broadcast(evt, except) {
    const line = JSON.stringify(evt);
    for (const ws of this.state.getWebSockets('peer')) if (ws !== except) send(ws, line);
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
    if (m.t === 'move') {
      Object.assign(me, { page: clean(m.page, 120), x: +m.x || 0, y: +m.y || 0 });
      ws.serializeAttachment(me);
      return this.broadcast({ t: 'move', id: me.id, page: me.page, x: me.x, y: me.y }, ws);
    }
    if (m.t === 'gone') {
      Object.assign(me, { x: null, y: null });
      ws.serializeAttachment(me);
      return this.broadcast({ t: 'move', id: me.id, page: me.page, x: null, y: null }, ws);
    }
    if (m.t === 'sel') {
      Object.assign(me, { page: clean(m.page, 120), sel: (Array.isArray(m.sel) ? m.sel : []).slice(0, 50).map((s) => clean(s, 200)) });
      ws.serializeAttachment(me);
      return this.broadcast({ t: 'sel', id: me.id, page: me.page, sel: me.sel }, ws);
    }
    if (m.t === 'view') {
      const v = m.view || {};
      me.view = { page: clean(v.page, 120), x: +v.x || 0, y: +v.y || 0, z: +v.z || 1, w: +v.w || 0, h: +v.h || 0 };
      ws.serializeAttachment(me);
      return this.broadcast({ t: 'view', id: me.id, view: me.view }, ws);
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
