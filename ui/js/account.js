import { h, toast } from './dom.js';
import { initials } from './cloud.js';

/**
 * Your Taste account, as the dashboard and the canvas show it. Signing in
 * opens the relay in the browser, where Cloudflare Access emails a code; the
 * page here waits for the relay to send the browser back to this Taste.
 */

export const A = { account: null, relay: '', loaded: false, waiting: null };

const call = async (method, url, body) => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || `${r.status}`);
  return out;
};

/** Reads the account; `fresh` also asks the relay, for a name changed on another computer. */
export async function loadAccount(fresh = false) {
  const r = await call('GET', `/api/home/account${fresh ? '?fresh=1' : ''}`).catch(() => null);
  if (r) Object.assign(A, { account: r.account, sync: r.sync, relay: A.loaded ? A.relay : r.relay || A.relay, loaded: true });
  else A.loaded = true;
  return A.account;
}

/** A face: the picture when there is one, else initials on the person's colour. */
export function face(p, size = 24) {
  const style = `--c: ${p?.color || 'var(--chrome-3)'}; --s: ${size}px`;
  return h('span.face', { style, 'aria-hidden': 'true' }, p?.pic ? h('img', { src: p.pic, alt: '', referrerpolicy: 'no-referrer' }) : initials(p?.name));
}

const native = () => document.documentElement.classList.contains('native') && !!window.webkit?.messageHandlers?.taste;

/**
 * Opens the relay's sign-in in the browser and waits for it; `done(account)`
 * once signed in. Call it from the click itself: a browser opens the tab
 * only then. The Mac app sends any page that is not Taste's to the browser.
 */
export async function signIn(relay, done) {
  stopWaiting();
  const tab = native() ? null : window.open('', '_blank');
  if (tab) tab.opener = null;
  let url;
  try {
    url = (await call('POST', '/api/home/account/login', { relay })).url;
  } catch (e) {
    tab?.close();
    throw e;
  }
  if (tab) tab.location = url;
  else location.href = url;
  const started = Date.now();
  const tick = async () => {
    if (!A.waiting) return;
    const account = await loadAccount();
    if (account) {
      stopWaiting();
      toast(`Signed in as ${account.email}`);
      return done(account);
    }
    if (Date.now() - started > 15 * 60e3) return stopWaiting(), done(null);
    A.waiting = setTimeout(tick, 1500);
  };
  A.waiting = setTimeout(tick, 1500);
}

export function stopWaiting() {
  clearTimeout(A.waiting);
  A.waiting = null;
}

export const signOut = () => call('POST', '/api/home/account/logout').then(() => ((A.account = null), true));
export const saveProfile = (patch) => call('PATCH', '/api/home/account', patch).then((r) => (A.account = r.account));
export const removePicture = () => call('DELETE', '/api/home/account/picture').then((r) => (A.account = r.account));

/** A picture the person chose, made a 160px square, sent as WebP (or PNG where WebP is not made). */
export async function setPicture(file) {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 160 });
  canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
  let blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.86));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const data = btoa(bin);
  const r = await call('PUT', '/api/home/account/picture', { type: blob.type, data });
  return (A.account = r.account);
}
