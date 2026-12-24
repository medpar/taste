import { api } from '../api.js';
import { CLOUD, canEdit } from '../cloud.js';
import { attempt, h, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S, allItems, emit } from '../store.js';

/**
 * The Live app section's own controls: how current its screens are, the
 * button that captures them now, and the way in to an app that asks for a
 * sign-in.
 */

const live = () => allItems().filter((i) => i.kind === 'live');
export const syncing = () => !!S.live?.syncing;

export async function sync() {
  if (syncing()) return;
  if (!live().length) return toast('No live screens yet. Add one with: taste add /route');
  S.live = { ...S.live, syncing: true };
  emit('live');
  const r = await attempt(() => api('POST', '/api/sync', {}));
  S.live = { ...S.live, syncing: false };
  emit('live');
  if (!r) return;
  const n = r.results.length;
  const changed = r.results.filter((x) => x.status === 'changed').length;
  const failed = r.results.filter((x) => x.status === 'error');
  if (failed.length) toast(`${failed.length} of ${n} screens could not be captured: ${failed[0].error}`, { error: true });
  else toast(changed ? `${changed} of ${n} screens changed` : `${n} screens are up to date`);
}

const hostOf = (it) => {
  try {
    return new URL(it.url || S.sources[it.source]?.url || Object.values(S.sources)[0]?.url).host;
  } catch {
    return 'the app';
  }
};

/** Opens a Chrome window to sign in to the app behind a screen. Its screens are captured again when the window closes. */
export async function signIn(it) {
  if (S.live?.signingIn) return toast('The sign-in window is open already. Close it when you are in.');
  const host = hostOf(it);
  S.live = { ...S.live, signingIn: host };
  emit('live');
  toast(`Sign in to ${host} in the Chrome window, then close it`);
  const r = await attempt(() => api('POST', '/api/signin', { id: it.id }));
  if (!r) return;
  const out = r.results.filter((x) => x.status === 'sign-in').length;
  if (out) toast(`${host} still asks for a sign-in on ${out} of ${r.results.length} screens`, { error: true });
  else toast(`Signed in to ${host}: ${r.results.length} screens updated`);
}

/** "now", "4 min ago", "3 h ago", "2 d ago". */
function ago(t) {
  const min = Math.floor((Date.now() - t) / 60000);
  if (min < 2) return 'now';
  if (min < 60) return `${min} min ago`;
  return min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`;
}

/** What goes at the end of the section's heading. While it is folded, that says so when an app asks for a sign-in. */
export function liveHead(folded = false) {
  if (CLOUD) return null;
  const at = Math.max(S.live?.checkedAt || 0, S.syncedAt || 0);
  const busy = syncing();
  const out = folded && canEdit() ? live().filter((it) => it.signIn).length : 0;
  const text = busy ? 'Syncing' : out ? 'Needs a sign-in' : at ? ago(at) : '';
  const about = busy ? 'Capturing the live screens' : out ? `${out} ${out === 1 ? 'screen needs' : 'screens need'} a sign-in. Open the section to sign in.` : `Checked ${new Date(at).toLocaleString()}. Screens of a deployed site stay current by themselves.`;
  return h(
    'span.side-live',
    {},
    text ? h('span.side-ago', { title: about }, text) : null,
    h('button.icon-btn', { title: 'Sync live screens now  ⇧S', 'aria-label': 'Sync live screens', disabled: busy, class: busy ? 'is-turning' : '', onclick: () => sync() }, icon('sync')),
  );
}

/** One row per app that asks for a sign-in, at the top of the section. */
export function signInRows() {
  if (CLOUD || !canEdit()) return null;
  const apps = new Map(); // host -> its screens
  for (const it of live()) if (it.signIn) apps.set(hostOf(it), [...(apps.get(hostOf(it)) || []), it]);
  return [...apps].map(([host, list]) => {
    const open = S.live?.signingIn && S.live.signingIn.endsWith(host);
    const what = `${list.length} ${list.length === 1 ? 'needs' : 'need'} a sign-in`;
    return h('div.side-signin', {}, h('span.side-signin-text', { title: `${host} asks who you are on ${list.length} of these screens` }, h('b', {}, host), h('span', {}, open ? 'Close the window when you are in' : what)), h('button.btn.btn-line', { disabled: !!S.live?.signingIn, onclick: () => signIn(list[0]) }, open ? 'Waiting' : 'Sign in'));
  });
}

// "4 min ago" is only true for a minute.
setInterval(() => document.visibilityState === 'visible' && live().length && emit('live'), 60000);
