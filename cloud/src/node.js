import { Buffer } from 'node:buffer';

/**
 * Taste's server answers Node's request and response objects. These are the
 * few parts of them its handlers use, so the room can call those handlers with
 * a Worker's Request and turn what they write into a Response.
 */

export function fakeReq(method, headers, body) {
  const listeners = {};
  queueMicrotask(() => {
    if (body.length) listeners.data?.forEach((f) => f(body));
    listeners.end?.forEach((f) => f());
  });
  return {
    method,
    headers,
    on(ev, fn) {
      (listeners[ev] ||= []).push(fn);
      return this;
    },
    destroy() {},
  };
}

export function fakeRes() {
  const out = { status: 200, headers: {}, chunks: [], headersSent: false };
  out.writeHead = (status, headers = {}) => {
    out.status = status;
    Object.assign(out.headers, headers);
    out.headersSent = true;
  };
  out.write = (c) => out.chunks.push(Buffer.from(c));
  out.end = (c) => c != null && out.write(c);
  out.toResponse = () => new Response(out.status === 304 ? null : Buffer.concat(out.chunks), { status: out.status, headers: out.headers });
  return out;
}
