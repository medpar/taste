import path from 'node:path';
import { launch } from './chrome.js';
import { HOME } from './project.js';
import { TasteError, readJSON, sleep, writeJSON } from './util.js';

/**
 * The sites the person signed in to for their live screens. The session
 * itself stays in Taste's own Chrome profile (~/.taste/chrome); this is only
 * the list of addresses, so the canvas knows which screens to load with it.
 */
const file = () => path.join(HOME, 'signins.json');

export const signedIn = (origin) => !!(readJSON(file(), {}) || {})[origin];

export function rememberSignIn(origin) {
  const all = readJSON(file(), {}) || {};
  writeJSON(file(), { ...all, [origin]: new Date().toISOString() });
}

/** Whether an address is where an app asks who you are. */
export const isSignIn = (pathname) => /(?:^|[/_-])(?:sign|log)[-_]?in(?:[/_-]|$)|\/(?:auth|sso|oauth2?)(?:\/|$)/i.test(pathname);

/** Opens a Chrome window at `url`, in the profile the captures use, and answers when the person closes it. */
export async function signInWindow(url) {
  const browser = await launch({ headless: false, url });
  try {
    if (browser.scratch) throw new TasteError('An open canvas is using the browser Taste signs in with. Sign in from that canvas, or try again in a minute.');
    // On a Mac Chrome stays open without windows, so it is the last tab that says they are done.
    let left = false;
    browser.process.once('exit', () => (left = true));
    while (!left) {
      await sleep(500);
      if (!left && !(await browser.tabs().catch(() => [])).length) break;
    }
  } finally {
    await browser.close().catch(() => {});
  }
  rememberSignIn(new URL(url).origin);
}
