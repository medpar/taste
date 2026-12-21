import { attempt, dialog, h, menu, toast } from '../dom.js';
import { icon } from '../icons.js';
import { isNative, post } from './native.js';
import { openProject } from '../tabbar.js';
import { api, tilde as home } from './api.js';
import { pickedMenu } from './bulk.js';
import { isPicked, pick, pickBox, pickClick, pickedRepos } from './select.js';

/** The designs as cards or rows, and what can be done to one. */

export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Opens a design on its tab, in this window. */
export async function openDesign(d) {
  if (d.missing) return toast(`${home(d.repo)} has no taste folder any more.`, { error: true });
  return openProject(d.repo);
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
  menu(
    anchor,
    [
      !d.missing && { label: 'Open', kbd: '↵', run: () => openDesign(d) },
      !d.missing && { label: isNative() ? 'Show in Finder' : 'Show folder', run: () => (isNative() ? post({ type: 'reveal', repo: d.repo }) : attempt(() => api('POST', '/api/home/reveal', { repo: d.repo }))) },
      '-',
      d.archived ? { label: 'Restore', run: () => archive(false) } : { label: 'Archive', run: () => archive(true) },
      { label: 'Remove from list', run: forget },
      !d.missing && '-',
      !d.missing && { label: 'Delete…', danger: true, run: () => confirmDelete(d, (r) => r && (reload(), toast(`Moved ${d.name}'s taste folder to the Trash`))) },
    ],
    { onClose: () => btn?.setAttribute('aria-expanded', 'false') },
  );
}

/** The thumbnail; a row is too narrow for the words, and says them beside it. */
function cover(d, small = false) {
  if (d.cover) return h('div.card-cover', {}, h('img', { src: `/home/cover?repo=${encodeURIComponent(d.repo)}&id=${encodeURIComponent(d.cover.id)}&v=${d.cover.v}`, alt: '', loading: 'lazy', decoding: 'async', draggable: false }));
  return h('div.card-cover', {}, h('div.card-blank', {}, d.missing ? (small ? '' : 'Folder not found') : (d.name[0] || '?').toUpperCase()));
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
// A right-click on one of several picked designs acts on all of them.
const context = (d, list, reload) => (e) => {
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  if (isPicked(d) && pickedRepos().length > 1) pickedMenu(at, list, reload);
  else designMenu(at, d, reload);
};
const open = (d) => (e) => pickClick(e, d) || openDesign(d);
const marks = (d) => [d.missing ? 'is-missing' : '', isPicked(d) ? 'is-picked' : ''].join(' ').trim();

export function cards(list, reload) {
  return h(
    'div.cards',
    { role: 'list' },
    list.map((d) =>
      h(
        'div.card',
        { role: 'listitem', class: marks(d), 'data-repo': d.repo, oncontextmenu: context(d, list, reload) },
        h('button.card-open', { title: home(d.repo), onclick: open(d) }, cover(d), h('div.card-text', {}, h('div.card-name', {}, d.name), h('div.card-meta', {}, meta(d)))),
        pickBox(d),
        more(d, reload),
      ),
    ),
  );
}

export function rows(list, reload) {
  return h(
    'div.list',
    { role: 'list' },
    h('div.list-row.list-head', { 'aria-hidden': 'true' }, h('span'), h('span'), h('span', {}, 'Name'), h('span', {}, 'Folder'), h('span', {}, 'Edited'), h('span')),
    list.map((d) =>
      h(
        'div.list-row',
        {
          role: 'listitem',
          tabIndex: 0,
          class: marks(d),
          'data-repo': d.repo,
          onclick: open(d),
          // Enter opens the design, Space picks it.
          onkeydown: (e) => e.target === e.currentTarget && (e.key === 'Enter' ? openDesign(d) : e.key === ' ' && (e.preventDefault(), pick(d, { range: e.shiftKey }))),
          oncontextmenu: context(d, list, reload),
        },
        pickBox(d),
        cover(d, true),
        h('div', {}, h('div.card-name', {}, d.name), h('div.card-meta', {}, d.missing ? 'Folder not found' : meta(d).replace(/^Edited [^·]*· ?/, ''))),
        h('span.list-path', { title: d.repo }, home(d.repo)),
        h('span.list-when', {}, d.edited ? ago(d.edited) : ''),
        more(d, reload),
      ),
    ),
  );
}
