/**
 * The owner's end of a room's socket, the fast way files go between this
 * computer and the cloud copy. Files go up in batches, as `put` messages the
 * room answers with an `ack` once it has written them and told everyone
 * looking; files people change there come down in the room's `files`
 * message, with the bytes of the small ones. A socket that stops answering
 * (a laptop that slept, a network that changed) counts as closed at once, so
 * nothing waits on it.
 */

/** Files bigger than this go by HTTP, one request each. */
export const INLINE = 256 << 10;
const MESSAGE = 640 << 10; // raw bytes in one message: about 900 KB once in base64
const ANSWER = 15000; // the longest the room may take to answer
const PING = 25000;

export class Channel {
  /** `on`: `{open(), files(msg), closed(reason)}`. */
  constructor(url, on) {
    this.on = on;
    this.waiting = new Map();
    this.n = 0;
    this.heard = Date.now();
    const ws = (this.ws = new WebSocket(url));
    // A relay that takes the connection and never answers is as good as down.
    this.opening = setTimeout(() => this.end('The relay did not answer.'), ANSWER);
    ws.onopen = () => {
      clearTimeout(this.opening);
      this.heard = Date.now();
      this.timer = setInterval(() => this.check(), PING);
      this.timer.unref?.();
      on.open();
    };
    ws.onmessage = (e) => this.message(e.data);
    ws.onclose = (e) => this.end(e.reason || 'The connection closed.');
    ws.onerror = () => {};
  }

  get live() {
    return !this.done && this.ws.readyState === 1;
  }

  message(data) {
    this.heard = Date.now();
    if (data === 'pong') return;
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.id != null && this.waiting.has(m.id)) {
      const w = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      clearTimeout(w.timer);
      return m.error ? w.reject(new Error(m.error)) : w.resolve(m);
    }
    if (m.t === 'files') this.on.files(m);
  }

  /** Sends a message and waits for the answer with its id. */
  ask(msg) {
    if (!this.live) return Promise.reject(new Error('Not connected to the relay.'));
    const id = ++this.n;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.end('The relay stopped answering.'), ANSWER);
      this.waiting.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  send(msg) {
    if (this.live) this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  /** What the room holds: `{files: {path: sha}, about}`. */
  manifest() {
    return this.ask({ t: 'manifest' });
  }

  /**
   * Writes files there: `[{path, data: Buffer | null, base?}]`, null to remove.
   * A file with `base` (the sha last seen there, null for none) is written only
   * if the room still holds that; otherwise it comes back among the conflicts,
   * as `{path, data: Buffer | null}`. An empty list still tells the room an
   * upload is done.
   */
  async put(files) {
    const conflicts = [];
    const batches = [[]];
    let size = 0;
    for (const f of files) {
      const len = f.data?.length || 0;
      if (size + len > MESSAGE && batches.at(-1).length) batches.push([]), (size = 0);
      size += len;
      batches.at(-1).push({ path: f.path, data: f.data ? f.data.toString('base64') : null, ...(f.base !== undefined ? { base: f.base } : {}) });
    }
    // Pipeline at most 2 batches at once so large syncs never start 50 timers ahead of the socket queue.
    const answers = new Array(batches.length);
    const last = batches.length - 1;
    let next = 0;
    const worker = async () => {
      while (next < batches.length) {
        const i = next++;
        answers[i] = await this.ask({ t: 'put', files: batches[i], ...(i < last ? { more: true } : {}) });
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, batches.length) }, worker));
    for (const a of answers) for (const c of a.conflicts || []) conflicts.push({ path: c.path, data: c.data == null ? null : Buffer.from(c.data, 'base64') });
    return conflicts;
  }

  /** No word from the room for a while: ask, and give up on a socket that does not answer. */
  check() {
    if (Date.now() - this.heard > PING + ANSWER) return this.end('The relay stopped answering.');
    this.send('ping');
  }

  end(reason) {
    if (this.done) return;
    this.done = true;
    clearTimeout(this.opening);
    clearInterval(this.timer);
    for (const w of this.waiting.values()) clearTimeout(w.timer), w.reject(new Error(reason));
    this.waiting.clear();
    try {
      this.ws.close();
    } catch {}
    this.on.closed(reason);
  }

  close() {
    this.on = { open() {}, files() {}, closed() {} };
    this.end('Closed.');
  }
}
