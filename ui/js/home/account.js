import { attempt, dialog, h, menu, toast } from '../dom.js';
import { icon } from '../icons.js';
import { COLORS } from '../cloud.js';
import { A, face, loadAccount, removePicture, saveProfile, setPicture, signIn, signOut, stopWaiting } from '../account.js';
import { api } from './designs.js';

/** The account in the dashboard: its section in Settings, the button above the list, and Shared with you. */

const DOCS = 'https://medpar.github.io/taste/docs/sharing#accounts';
const ROLE = { owner: 'Yours', edit: 'Can edit', comment: 'Can comment' };
let shared = null;

async function start(relay, redraw) {
  await attempt(() =>
    signIn(relay, (account) => {
      shared = null;
      redraw();
      if (!account) toast('Nobody signed in within 15 minutes. Try again.', { error: true });
    }),
  );
  redraw();
}

function signedOut(redraw) {
  // What is typed survives the page redrawing (a reload when the window comes back to the front).
  const relay = h('input.input', { value: A.relay, placeholder: 'https://taste-cloud.<you>.workers.dev', 'aria-label': 'Relay address', spellcheck: false, oninput: (e) => (A.relay = e.target.value) });
  const go = () => (relay.value.trim() ? start(relay.value.trim(), redraw) : relay.focus());
  relay.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  if (A.waiting)
    return [
      h('p', {}, 'Check your browser: enter your email there, then the code Cloudflare sends you. This page signs you in as soon as you have.'),
      h('div.acct-actions', {}, h('button.btn.btn-line', { onclick: () => (stopWaiting(), redraw()) }, 'Cancel')),
    ];
  return [
    h('p', {}, 'Sign in to share projects as yourself, to see the projects shared with you on any computer, and to choose who can open them. There is no password: you get a code by email.'),
    h('div.acct-signin', {}, relay, h('button.btn.btn-solid', { onclick: go }, 'Sign in')),
    h('p.acct-hint', {}, 'The address of your relay, the Cloudflare Worker that shared projects live on. ', h('a', { href: DOCS, target: '_blank', rel: 'noopener' }, 'How to set one up')),
  ];
}

function signedIn(a, redraw) {
  const name = h('input.input', { value: a.name, maxlength: 40, 'aria-label': 'Your name' });
  const saveName = async () => {
    const v = name.value.trim();
    if (!v || v === A.account?.name) return;
    if (await attempt(() => saveProfile({ name: v }))) toast('Saved your name'), redraw();
  };
  name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
  name.addEventListener('blur', saveName);
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: async () => file.files[0] && (await attempt(() => setPicture(file.files[0]))) && redraw() });
  const colors = h(
    'div.share-colors',
    { role: 'radiogroup', 'aria-label': 'Your colour' },
    COLORS.map((c) => h('button', { role: 'radio', 'aria-checked': String(c === a.color), 'aria-label': c, title: 'Your colour, for your pointer and your selections', style: `--c: ${c}`, onclick: async () => (await attempt(() => saveProfile({ color: c }))) && redraw() })),
  );
  const out = async () => (await attempt(signOut)) && ((shared = null), redraw());
  const setCopies = async (on) => {
    const r = await attempt(() => api('PUT', '/api/home/account/copies', { on }));
    if (r) Object.assign(A, { account: r.account, sync: r.sync }), toast(on ? 'Cloud copies on' : 'Cloud copies off'), redraw();
  };
  const turnOff = () => {
    const { close } = dialog(
      'Turn cloud copies off?',
      h('p', {}, `Taste deletes the private copies of your projects from ${a.relay.replace(/^https?:\/\//, '')} and stops syncing them. Your files here stay as they are, and projects you shared stay shared.`),
      h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-danger-solid', { onclick: () => (close(), setCopies(false)) }, 'Turn off and delete')),
    );
  };
  const s = A.sync;
  const state = !a.copies ? 'Keep a private copy of every project on your relay, to open it in any browser. Only you can open them.' : !s?.running ? 'On. Starting…' : s.offline ? `On. ${s.offline} of ${s.projects} offline${s.error ? `: ${s.error}` : ''}. Taste keeps trying.` : 'On. Every project syncs as you and your agents change it, and only you can open the copies.';
  return [
    h('p', {}, 'People in your shared projects see your name, colour and picture next to your pointer and your comments.'),
    h(
      'div.set-rows',
      {},
      h('div.set-row.acct-me', {}, face(a, 40), h('span', {}, name, h('small', {}, a.email)), file, h('button.btn.btn-line', { onclick: () => file.click() }, a.pic ? 'Change picture' : 'Add picture'), a.pic ? h('button.btn.btn-line', { onclick: async () => (await attempt(removePicture)) && redraw() }, 'Remove') : null),
      h('div.set-row', {}, h('span', {}, 'Colour'), colors),
      h('div.set-row', {}, h('span', {}, 'Relay'), h('span.home-path', {}, a.relay)),
      a.owner || a.copies
        ? h(
            'div.set-row.acct-copies',
            {},
            h('span', {}, 'Cloud copies', h('small', {}, state)),
            a.copies ? h('a.btn.btn-line', { href: `${a.relay}/`, target: '_blank', rel: 'noopener' }, 'Open') : null,
            h('button.btn', { class: a.copies ? 'btn-line' : 'btn-solid', onclick: () => (a.copies ? turnOff() : setCopies(true)) }, a.copies ? 'Turn off' : 'Turn on'),
          )
        : null,
      h('div.set-row', {}, h('span', {}, 'Sign out', h('small', {}, 'On this computer. Your shared projects stay shared.')), h('button.btn.btn-line', { onclick: out }, 'Sign out')),
    ),
  ];
}

let loadingAccount = false;

/** Settings › Account. */
export function accountSection(redraw) {
  if (!A.loaded && !loadingAccount) {
    loadingAccount = true;
    loadAccount(true).finally(() => ((loadingAccount = false), redraw()));
  }
  return h('section', {}, h('h2', {}, 'Account'), A.account ? signedIn(A.account, redraw) : signedOut(redraw));
}

/** The button at the top of the dashboard's side. */
export function accountButton(redraw) {
  const a = A.account;
  const open = (e) =>
    menu(
      e.currentTarget,
      a
        ? [{ label: a.email, disabled: true, run: () => {} }, '-', { label: 'Settings', run: () => (location.hash = 'settings') }, { label: 'Sign out', run: async () => (await attempt(signOut)) && ((shared = null), redraw()) }]
        : [{ label: 'Sign in…', run: () => (location.hash = 'settings') }, '-', { label: 'Settings', run: () => (location.hash = 'settings') }],
    );
  return h(
    'button.home-account',
    { 'aria-haspopup': 'menu', title: 'Account', onclick: open },
    a ? face(a, 24) : h('span.home-avatar', {}, icon('user', 14)),
    h('span', {}, h('b', {}, a ? a.name : 'Working locally'), h('small', {}, a ? a.email : 'Not signed in')),
    icon('down', 14),
  );
}

async function loadShared(redraw) {
  shared = 'loading';
  const r = await attempt(() => api('GET', '/api/home/shared'));
  shared = r ? r.rooms : [];
  redraw();
}

/** Shared with you: the projects you own or were invited to, on any computer you sign in on. */
export function sharedView(redraw) {
  if (!A.loaded) {
    if (!loadingAccount) {
      loadingAccount = true;
      loadAccount().finally(() => ((loadingAccount = false), redraw()));
    }
    return null;
  }
  if (!A.account)
    return h('div.home-empty', {}, h('h2', {}, 'Sign in to see what is shared with you'), h('p', {}, 'Projects people invite your email to, and the ones you share, show here on any computer you sign in on.'), h('div', {}, h('button.btn.btn-solid', { onclick: () => (location.hash = 'settings') }, 'Sign in')));
  if (shared === null) loadShared(redraw);
  if (!Array.isArray(shared)) return null;
  if (!shared.length) return h('div.home-empty', {}, h('h2', {}, 'Nothing shared with you yet'), h('p', {}, 'When someone invites your email to a project, it shows here. So do the projects you share.'));
  return h(
    'div.set-rows.acct-shared',
    {},
    shared.map((r) =>
      h(
        'div.set-row',
        {},
        h('span', {}, h('b', {}, r.name || 'Untitled'), h('small', {}, r.role !== 'owner' ? `Shared by ${r.owner || 'someone'}` : r.open || r.people ? 'Shared by you' : 'Your cloud copy, from another computer')),
        h('span.set-state', {}, ROLE[r.role] || ''),
        h('a.btn.btn-line', { href: r.url, target: '_blank', rel: 'noopener', title: 'Opens in your browser' }, 'Open'),
      ),
    ),
  );
}

/** Forgets the list, so the next visit asks the relay again. */
export const refreshShared = () => (shared = null);
