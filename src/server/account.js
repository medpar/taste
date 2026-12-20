import { finishLogin, loginUrl, publicAccount, readAccount, refreshAccount, setCopies, setPicture, sharedRooms, signOut, updateAccount } from '../core/account.js';
import { ensureSync, stopSync, syncState } from './background.js';
import { readCloud } from '../core/share.js';
import { TasteError } from '../core/util.js';
import { send } from './respond.js';

/**
 * Your account, for Settings and Your designs. Signing in opens the relay's
 * /auth in the browser; Cloudflare Access asks for the code it emailed, and
 * the relay sends the browser back here, to /home/account/done, with the
 * session. Every canvas serves these too, so whichever page started the
 * sign-in gets the answer.
 */

const TYPES = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1 };

/** How the background sync is doing, for Settings: `{running, projects, live, offline}`. */
function syncSummary() {
  const s = syncState();
  const list = Object.values(s?.projects || {});
  return { running: !!s, projects: list.length, live: list.filter((p) => p.status === 'live').length, offline: list.filter((p) => p.status === 'offline').length, error: list.find((p) => p.error)?.error || null };
}

/** Answers /api/home/account… and /api/home/shared; undefined for anything else. */
export async function accountApi(req, url, body) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/home/account') {
    const a = readAccount();
    if (a && url.searchParams.get('fresh')) await refreshAccount().catch(() => {});
    return { account: publicAccount(), relay: a?.relay || readCloud().relay || '', sync: syncSummary() };
  }
  // Cloud copies: on starts the background sync; off stops it and deletes the private copies.
  if (route === 'PUT /api/home/account/copies') {
    setCopies(!!body.on);
    if (body.on) ensureSync();
    else {
      stopSync();
      await (await import('./sync.js')).dropCopies();
    }
    return { account: publicAccount(), sync: syncSummary() };
  }
  if (route === 'POST /api/home/account/login') return { url: loginUrl(body.relay, `http://${req.headers.host}/home/account/done`) };
  if (route === 'PATCH /api/home/account') return { account: await updateAccount(body) };
  if (route === 'PUT /api/home/account/picture') {
    if (!TYPES[body.type] || typeof body.data !== 'string') throw new TasteError('A picture is a PNG, JPEG or WebP image.');
    return { account: await setPicture(Buffer.from(body.data, 'base64'), body.type) };
  }
  if (route === 'DELETE /api/home/account/picture') return { account: await setPicture(null) };
  if (route === 'POST /api/home/account/logout') return signOut().then(() => ({ account: null }));
  if (route === 'GET /api/home/shared') return { rooms: readAccount() ? await sharedRooms() : [] };
  return undefined;
}

// The sign-in may have taken this very tab away from Taste: the way back is on the page.
const PAGE = (title, text) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>:root{color-scheme:light dark;font:15px/1.5 system-ui,-apple-system,sans-serif}body{max-width:420px;margin:18vh auto;padding:0 24px}h1{font-size:20px;margin:0 0 8px}p{margin:0 0 16px;color:GrayText}a{color:inherit}</style>
</head><body><h1>${title}</h1><p>${text}</p><a href="/home#settings">Back to Taste</a></body></html>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** GET /home/account/done?state=…&token=…: the browser, back from the relay. */
export async function accountDone(req, res, url) {
  try {
    const me = await finishLogin(url.searchParams.get('state'), url.searchParams.get('token'));
    ensureSync();
    send(res, 200, PAGE('You are signed in to Taste', `As ${esc(me.email)}. You can close this tab.`), { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  } catch (e) {
    send(res, 400, PAGE('Taste could not sign you in', esc(e.message)), { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  }
}
