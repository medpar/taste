import { attempt, dialog, h, menu, toast } from '../dom.js';
import { icon } from '../icons.js';
import { isNative, post } from './native.js';

/** The designs as cards or rows, and what can be done to one. */

const home = (p) => p.replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, '~');

export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const api = (method, url, body) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => {
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || `${r.status}`);
    return out;
  });

export async function openDesign(d) {
  if (d.missing) return toast(`${home(d.repo)} has no taste folder any more.`, { error: true });
  if (isNative()) return post({ type: 'open', repo: d.repo });
  const r = await attempt(() => api('POST', '/api/home/open', { repo: d.repo }));
  if (r?.url) location.assign(r.url);
}

function confirmDelete(d, done) {
  const { close } = dialog(
    `Delete ${d.name}?`,
    h('p', {}, `This moves ${home(d.repo)}/taste to the Trash: its pages, comments and tokens. The rest of the project stays where it is, and you can put the folder back from the Trash.`),
    h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-solid.btn-danger-solid', { onclick: async () => (close(), done(await attempt(() => api('DELETE', '/api/home/designs', { repo: d.repo, trash: true })))) }, 'Move to Trash')),
  );
}

/** The ⋯ menu of a design, or its right-click menu. */
export function designMenu(anchor, d, reload) {
  const archive = async (on) => {
    if (!(await attempt(() => api('PATCH', '/api/home/designs', { repo: d.repo, archived: on })))) return;
    reload();
    const undo = h('button.toast-link', { onclick: async (e) => (e.currentTarget.closest('.toast')?.remove(), await api('PATCH', '/api/home/designs', { repo: d.repo, archived: !on }), reload()) }, 'Undo');
    toast(h('span', {}, on ? `Archived ${d.name}. ` : `Restored ${d.name}. `, undo));
  };
  const forget = async () => (await attempt(() => api('DELETE', '/api/home/designs', { repo: d.repo }))) && reload();
  const btn = anchor.nodeType ? anchor : null;
  btn?.setAttribute('aria-expanded', 'true');
  const el = menu(anchor, [
    !d.missing && { label: 'Open', kbd: '↵', run: () => openDesign(d) },
    !d.missing && { label: isNative() ? 'Show in Finder' : 'Show folder', run: () => (isNative() ? post({ type: 'reveal', repo: d.repo }) : attempt(() => api('POST', '/api/home/reveal', { repo: d.repo }))) },
    '-',
    d.archived ? { label: 'Restore', run: () => archive(false) } : { label: 'Archive', run: () => archive(true) },
    { label: 'Remove from list', run: forget },
    !d.missing && '-',
    !d.missing && { label: 'Delete…', danger: true, run: () => confirmDelete(d, (r) => r && (reload(), toast(`Moved ${d.name}'s taste folder to the Trash`))) },
  ]);
  new MutationObserver((_, obs) => !el.isConnected && (btn?.setAttribute('aria-expanded', 'false'), obs.disconnect())).observe(document.body, { childList: true });
}

function cover(d) {
  if (d.cover) return h('div.card-cover', {}, h('img', { src: `/home/cover?repo=${encodeURIComponent(d.repo)}&id=${encodeURIComponent(d.cover.id)}&v=${d.cover.v}`, alt: '', loading: 'lazy', draggable: false }));
  return h('div.card-cover', {}, h('div.card-blank', {}, d.missing ? 'Folder not found' : (d.name[0] || '?').toUpperCase()));
}

function meta(d) {
  if (d.missing) return home(d.repo);
  const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  // A design without screens yet, such as a moodboard, counts its pages instead.
  const size = d.screens ? n(d.screens, 'screen') : d.pages ? n(d.pages, 'page') : null;
  const parts = [d.edited ? `Edited ${ago(d.edited)}` : null, size, d.comments ? n(d.comments, 'open comment') : null];
  return parts.filter(Boolean).join(' · ');
}

const more = (d, reload) => h('button.icon-btn.card-more', { title: 'More', 'aria-label': `More for ${d.name}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => (e.stopPropagation(), designMenu(e.currentTarget, d, reload)) }, icon('more'));
const context = (d, reload) => (e) => (e.preventDefault(), designMenu({ x: e.clientX, y: e.clientY }, d, reload));

export function cards(list, reload) {
  return h(
    'div.cards',
    { role: 'list' },
    list.map((d) =>
      h(
        'div.card',
        { role: 'listitem', class: d.missing ? 'is-missing' : '', oncontextmenu: context(d, reload) },
        h('button.card-open', { title: home(d.repo), onclick: () => openDesign(d) }, cover(d), h('div.card-text', {}, h('div.card-name', {}, d.name), h('div.card-meta', {}, meta(d)))),
        more(d, reload),
      ),
    ),
  );
}

export function rows(list, reload) {
  return h(
    'div.list',
    { role: 'list' },
    h('div.list-row.list-head', { 'aria-hidden': 'true' }, h('span'), h('span', {}, 'Name'), h('span', {}, 'Folder'), h('span', {}, 'Edited'), h('span')),
    list.map((d) =>
      h(
        'div.list-row',
        { role: 'listitem', tabIndex: 0, onclick: () => openDesign(d), onkeydown: (e) => e.key === 'Enter' && openDesign(d), oncontextmenu: context(d, reload) },
        cover(d),
        h('div', {}, h('div.card-name', {}, d.name), h('div.card-meta', {}, d.missing ? 'Folder not found' : meta(d).replace(/^Edited [^·]*· ?/, ''))),
        h('span.list-path', { title: d.repo }, home(d.repo)),
        h('span.list-when', {}, d.edited ? ago(d.edited) : ''),
        more(d, reload),
      ),
    ),
  );
}
