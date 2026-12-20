/**
 * A canvas shown as a pane of the split view (`host.js`) runs in a frame of
 * the host page, which may be another project's server. It draws no tab row:
 * it tells the host which page it shows and when it is clicked, and hands it
 * what its row would have done. Only a page served by this machine can be the
 * host.
 */

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

function hostOrigin() {
  if (window.parent === window) return null;
  const asked = new URLSearchParams(location.search).has('pane') || window.name === 'taste-pane';
  let origin = null;
  try {
    origin = location.ancestorOrigins?.[0] || new URL(document.referrer).origin;
    const u = new URL(origin);
    if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname)) origin = null;
  } catch {
    origin = null;
  }
  return asked ? origin : null;
}

/** The host's origin when this canvas is a pane, or null. */
export const PANE = hostOrigin();
document.documentElement.classList.toggle('pane', !!PANE);

/** Sends the host a message: focus, state, goTo, close, step or home. */
export function toHost(type, data = {}) {
  if (PANE) window.parent.postMessage({ taste: 'pane', type, ...data }, PANE);
}

/** Calls `fn` with what the host asks: { type: 'show', page }. */
export function onHost(fn) {
  addEventListener('message', (e) => {
    if (PANE && e.source === window.parent && e.origin === PANE && e.data?.taste === 'host') fn(e.data);
  });
}

if (PANE) {
  // A click or a key in this pane makes it the one the row and ⌘W act on.
  addEventListener('pointerdown', () => toHost('focus'), true);
  addEventListener('focus', () => toHost('focus'));
}
