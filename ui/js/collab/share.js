import { api } from '../api.js';
import { attempt, copy, dialog, h, menu, toast } from '../dom.js';
import { S, emit, on } from '../store.js';
import { CLOUD, COLORS, initials, me, picUrl, setMe } from '../cloud.js';
import { P, follow, hello, joinRoom, leaveRoom } from './presence.js';
import { accessBox } from './access.js';
import { face } from '../account.js';

/**
 * Sharing, as the toolbar shows it. On the owner's computer: the Share button
 * and its dialog (set up the relay, copy the links, stop sharing), and the
 * people in the room. In a shared copy: what this link may do and your name.
 */

export const SH = { info: null };
const DOCS = 'https://medpar.github.io/taste/docs/sharing';
const ROLE = { edit: 'Can edit', comment: 'Can comment', owner: 'Owner' };

const field = (label, input, hint) => h('label.share-field', {}, h('span', {}, label), input, hint ? h('small', {}, hint) : null);
const input = (value, props = {}) => h('input.input', { value: value || '', spellcheck: false, ...props });

function colorPick(current, onpick) {
  return h(
    'div.share-colors',
    { role: 'radiogroup', 'aria-label': 'Colour' },
    COLORS.map((c) => h('button', { role: 'radio', 'aria-checked': String(c === current), 'aria-label': c, title: 'Your colour', style: `--c: ${c}`, onclick: (e) => (onpick(c), e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === e.currentTarget)))) })),
  );
}

/** Your name and colour: asked once in a shared copy, and changed from the toolbar. */
export function askName(first = false) {
  let color = me().color;
  const name = input(me().name, { placeholder: 'Your name', maxlength: 40, autocomplete: 'name' });
  const save = () => {
    const v = name.value.trim();
    if (!v) return name.focus();
    setMe({ name: v, color });
    hello();
    close();
    emit('peers');
  };
  name.addEventListener('keydown', (e) => e.key === 'Enter' && save());
  const { close } = dialog(
    first ? `${CLOUD.project}, shared with you` : 'Your name',
    first ? h('p', {}, `${CLOUD.owner || 'Its owner'} shared this with you. ${CLOUD.role === 'edit' ? 'You can comment and change the design.' : 'You can look around and comment.'} Others here see your name next to your pointer and your comments.`) : null,
    field('Name', name),
    colorPick(color, (c) => ((color = c), name.focus())),
    CLOUD?.signIn ? h('p.share-or', {}, 'Have a Taste account? ', h('a', { href: CLOUD.signIn }, 'Sign in'), ' to use your name and picture, and to find this project again under Shared with you.') : null,
    h('div.dialog-actions', {}, first ? null : h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-solid', { onclick: save }, first ? 'Join' : 'Save')),
  );
}

/** Asks the canvas how sharing stands, and joins the room to see who is there. */
export async function refresh(info) {
  SH.info = info || (await api('GET', '/api/share').catch(() => null));
  const i = SH.info;
  if (i?.shared && i.presence) {
    // Signed in, the owner is their account everywhere; else the name given when sharing.
    if (i.account) setMe({ name: i.account.name, color: i.account.color, pic: i.account.pic ? i.account.pic.slice(i.account.relay.length) : null });
    else {
      if (me().pic) setMe({ pic: null }); // signed out: no account picture
      if (!me().name && i.name) setMe({ name: i.name });
    }
    joinRoom(i.presence);
  } else leaveRoom();
  emit('peers');
}

function linkRow(label, about, link) {
  return h('div.share-link', {}, h('div', {}, h('b', {}, label), h('small', {}, about)), h('input.input', { value: link, readOnly: true, onfocus: (e) => e.target.select(), 'aria-label': `${label} link` }), h('button.btn.btn-line', { onclick: () => copy(link, `Copied the ${label.toLowerCase()} link`) }, 'Copy'));
}

const STATUS = { live: 'Live: changes go both ways as they happen.', syncing: 'Uploading…', offline: 'Offline: Taste keeps trying. What changes meanwhile syncs when it is back.', off: '' };

/** The Share dialog of the owner's canvas. */
export async function openShare() {
  await refresh();
  const i = SH.info || {};
  const name = input(i.name || me().name, { placeholder: 'Your name', maxlength: 40 });
  if (!i.shared && i.account) return shareAsYou(i);
  if (!i.shared) {
    const relay = input(i.relay, { placeholder: 'https://taste-cloud.<you>.workers.dev' });
    const key = input('', { type: 'password', placeholder: i.hasKey ? 'Saved' : 'SHARE_KEY of your relay' });
    const go = async (e) => {
      e.currentTarget.disabled = true;
      const r = await attempt(() => api('POST', '/api/share', { relay: relay.value.trim(), ...(key.value ? { key: key.value.trim() } : {}), name: name.value.trim() }));
      e.currentTarget.disabled = false;
      if (!r) return;
      setMe({ name: name.value.trim() || me().name });
      close();
      await refresh(r);
      openShare();
    };
    const { close } = dialog(
      `Share ${S.project?.name || 'this project'}`,
      h('p', {}, 'Taste uploads this project’s taste folder to your relay and keeps it in step with your files. People with a link see the canvas live, with everyone’s pointers, and comment or edit, also while your Taste is closed. Their changes come back to your files.'),
      h('div.share-signin', {}, h('span', {}, h('b', {}, 'Sign in to share as yourself'), h('small', {}, 'and to choose who can open the links, by email. You get a code by email: no password.')), h('a.btn.btn-solid', { href: '/home#settings' }, 'Sign in')),
      h(
        'details.share-key',
        { open: !!(i.relay && i.hasKey) },
        h('summary', {}, 'Or share with your relay’s key'),
        i.relay && i.hasKey ? null : h('p', {}, 'The relay is a small Cloudflare Worker you deploy once, in Taste’s cloud folder. ', h('a', { href: DOCS, target: '_blank', rel: 'noreferrer' }, 'How to set it up')),
        field('Relay', relay),
        field('Relay key', key, i.hasKey ? 'Leave empty to keep the saved key.' : null),
        field('Your name', name, 'Others see it next to your pointer and your comments.'),
        h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-solid', { onclick: go }, 'Share')),
      ),
    );
    return;
  }
  const people = [...P.peers.values()].filter((p) => p.name);
  const renew = (e) =>
    menu(e.currentTarget, [
      { label: 'New comment link', run: () => renewLinks(['comment']) },
      { label: 'New edit link', run: () => renewLinks(['edit']) },
      { label: 'New links for both', run: () => renewLinks(['comment', 'edit']) },
    ]);
  const renewLinks = async (roles) => {
    const r = await attempt(() => api('PATCH', '/api/share', { renew: roles }));
    if (!r) return;
    close();
    toast('The old links no longer work');
    await refresh(r);
    openShare();
  };
  const stop = () => {
    const c = dialog(
      'Stop sharing?',
      h('p', {}, 'This deletes the cloud copy and turns both links off. Your files stay as they are, with every change people made.'),
      h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => c.close() }, 'Cancel'), h('button.btn.btn-solid.btn-danger-solid', { onclick: async () => (c.close(), close(), await refresh(await attempt(() => api('DELETE', '/api/share'))), toast('Stopped sharing')) }, 'Stop sharing')),
    );
  };
  const { close } = dialog(
    `Share ${S.project?.name || 'this project'}`,
    h('p.share-status', { class: `is-${i.status}` }, h('span.share-dot'), i.error && i.status !== 'live' ? `${STATUS[i.status]} ${i.error}` : STATUS[i.status] || ''),
    linkRow('Comment', 'Look around, comment, reply, resolve', i.links.comment),
    linkRow('Edit', 'Also move, retype and restyle', i.links.edit),
    accessBox(!!i.account),
    people.length ? h('div.share-people', {}, h('b', {}, 'Here now'), people.map((p) => h('span.share-person', {}, h('i', { style: `--c: ${p.color}` }), p.name, h('small', {}, ROLE[p.role] || '')))) : null,
    h('div.dialog-actions', {}, h('button.btn.btn-line.btn-danger', { onclick: stop }, 'Stop sharing'), h('span.grow'), h('button.btn.btn-line', { onclick: renew, 'aria-haspopup': 'menu' }, 'New links'), h('button.btn.btn-solid', { onclick: () => close() }, 'Done')),
  );
}

/** Not shared yet, signed in: one click shares it as you. */
function shareAsYou(i) {
  const go = async (e) => {
    e.currentTarget.disabled = true;
    const r = await attempt(() => api('POST', '/api/share', {}));
    if (!r) return (e.currentTarget.disabled = false);
    close();
    await refresh(r);
    openShare();
  };
  const { close } = dialog(
    `Share ${S.project?.name || 'this project'}`,
    i.copy
      ? h('p', {}, 'Taste already keeps this project’s cloud copy on your relay, where only you can open it. Share it, and the people you invite see the canvas live, with everyone’s pointers, and comment or edit, also while your Taste is closed. Their changes come back to your files.')
      : h('p', {}, 'Taste uploads this project’s taste folder to your relay and keeps it in step with your files. People you share it with see the canvas live, with everyone’s pointers, and comment or edit, also while your Taste is closed. Their changes come back to your files.'),
    i.copy && i.copyUrl ? h('p.share-status', { class: `is-${i.status}` }, h('span.share-dot'), STATUS[i.status] ? `Cloud copy. ${STATUS[i.status]}` : 'Cloud copy.', ' ', h('a', { href: i.copyUrl, target: '_blank', rel: 'noopener' }, 'Open it')) : null,
    h('div.share-as', {}, face(i.account, 28), h('span', {}, h('b', {}, i.account.name), h('small', {}, `${i.account.email}, on ${i.account.relay.replace(/^https?:\/\//, '')}`))),
    h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-solid', { onclick: go }, 'Share')),
  );
}

/** The faces in the toolbar: everyone here, then the agent while it works. A click follows someone. */
export function avatars() {
  const list = [...P.peers.values()].filter((p) => p.name);
  const agent = S.working.length ? h('span.avatar.is-agent', { title: 'Your agent is working' }, 'AI') : null;
  if (!list.length && !agent) return null;
  return h(
    'div.avatars',
    {},
    list.slice(0, 5).map((p) =>
      h(
        'button.avatar',
        { style: `--c: ${p.color}`, class: P.following === p.id ? 'is-following' : '', title: P.following === p.id ? `Following ${p.name}: click to stop` : `${p.name}, ${(ROLE[p.role] || '').toLowerCase()}: click to follow`, 'aria-label': `Follow ${p.name}`, onclick: () => follow(P.following === p.id ? null : p.id) },
        p.pic ? h('img', { src: picUrl(p.pic, SH.info?.relay), alt: '', referrerpolicy: 'no-referrer' }) : initials(p.name),
      ),
    ),
    list.length > 5 ? h('span.avatar.is-more', { title: list.slice(5).map((p) => p.name).join(', ') }, `+${list.length - 5}`) : null,
    agent,
  );
}

/** The toolbar's sharing control. */
export function shareButton() {
  if (CLOUD?.user) return h('button.btn.btn-line', { onclick: cloudAccount, 'aria-haspopup': 'menu', title: `Signed in as ${CLOUD.user.email}` }, ROLE[CLOUD.role] || 'Shared');
  if (CLOUD) return h('button.btn.btn-line', { onclick: () => askName(), title: `You are ${me().name || 'a guest'}. Click to change your name` }, ROLE[CLOUD.role] || 'Shared');
  const i = SH.info;
  const live = i?.shared;
  return h('button.btn', { class: live ? 'is-shared' : '', onclick: openShare, title: live ? `Shared: ${STATUS[i.status] || ''}` : i?.copy ? `Share this project with people. Its private cloud copy: ${STATUS[i.status] || ''}` : 'Share this project with people' }, live ? h('span.share-dot', { class: `is-${i.status}` }) : null, live ? 'Shared' : 'Share');
}

/** In a shared copy, signed in: who you are, and signing out of this relay. */
function cloudAccount(e) {
  menu(e.currentTarget, [
    { label: `${CLOUD.user.name}, ${CLOUD.user.email}`, disabled: true, run: () => {} },
    '-',
    { label: 'Sign out', run: () => fetch('/account/out', { method: 'POST' }).finally(() => location.reload()) },
  ]);
}

export function initShare() {
  if (CLOUD) {
    if (!me().name) askName(true);
    return;
  }
  on('share', (info) => refresh(info));
  refresh();
}
