import { attempt, dialog, h, menu, toast } from '../dom.js';
import { icon } from '../icons.js';
import { api, tilde } from './api.js';
import { allPicked, pickAll, pickedRepos, unpick } from './select.js';

/**
 * What can be done to the picked designs at once: the bar that takes the
 * header's place while any are picked, and the right-click menu on one of them.
 */

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The picked designs among `designs`, in the order they are shown. */
export function chosen(designs) {
  const repos = new Set(pickedRepos());
  return designs.filter((d) => repos.has(d.repo));
}

async function archive(list, on, reload) {
  const repos = list.map((d) => d.repo);
  if (!(await attempt(() => api('PATCH', '/api/home/designs', { repos, archived: on })))) return;
  unpick();
  reload();
  const undo = h('button.toast-link', { onclick: async (e) => (e.currentTarget.closest('.toast')?.remove(), await attempt(() => api('PATCH', '/api/home/designs', { repos, archived: !on })), reload()) }, 'Undo');
  toast(h('span', {}, `${on ? 'Archived' : 'Restored'} ${count(list.length, 'design')}. `, undo));
}

async function forget(list, reload) {
  if (!(await attempt(() => api('DELETE', '/api/home/designs', { repos: list.map((d) => d.repo) })))) return;
  unpick();
  reload();
  toast(`Removed ${count(list.length, 'design')} from the list`);
}

/** Deletes after asking. Designs whose folder is already gone only leave the list, so alone they need no asking. */
export function removePicked(list, reload) {
  const real = list.filter((d) => !d.missing);
  const gone = list.length - real.length;
  if (!real.length) return forget(list, reload);
  const go = async () => {
    close();
    const done = await attempt(() => api('DELETE', '/api/home/designs', { repos: list.map((d) => d.repo), trash: true }));
    // Some may have gone to the Trash before one failed: the list shows where things stand.
    if (done) unpick();
    reload();
    if (done) toast(`Moved ${count(real.length, 'taste folder')} to the Trash${gone ? `, and removed ${gone} from the list` : ''}`);
  };
  const shown = real.slice(0, 6);
  const { close } = dialog(
    `Delete ${count(list.length, 'design')}?`,
    h(
      'p',
      {},
      real.length === 1
        ? `This moves ${tilde(real[0].repo)}/taste to the Trash: its pages, comments and tokens. The rest of the project stays where it is, and you can put the folder back from the Trash.`
        : 'This moves the taste folder of each of these projects to the Trash: its pages, comments and tokens. The rest of each project stays where it is, and you can put the folders back from the Trash.',
    ),
    real.length > 1 ? h('ul.bulk-names', {}, shown.map((d) => h('li', { title: d.repo }, d.name)), real.length > shown.length ? h('li', {}, `and ${real.length - shown.length} more`) : null) : null,
    gone ? h('p', {}, `${count(gone, 'other has', 'others have')} no taste folder any more and only leave${gone === 1 ? 's' : ''} the list.`) : null,
    h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-solid.btn-danger-solid', { onclick: go }, 'Move to Trash')),
  );
}

/** The header while designs are picked: how many, and what to do with them. */
export function pickBar(designs, reload, archived) {
  const list = chosen(designs);
  return h(
    'header.home-head.is-picking',
    {},
    h('button.icon-btn', { title: 'Clear selection  Esc', 'aria-label': 'Clear selection', onclick: unpick }, icon('close', 14)),
    h('h1', {}, `${list.length} selected`),
    allPicked() ? null : h('button.btn', { title: 'Select all  ⌘A', onclick: pickAll }, 'Select all'),
    h('button.btn.btn-line', { onclick: () => archive(list, !archived, reload) }, archived ? 'Restore' : 'Archive'),
    h('button.btn.btn-line', { onclick: () => forget(list, reload) }, 'Remove from list'),
    list.some((d) => !d.missing) ? h('button.btn.btn-line.btn-danger', { title: 'Delete  ⌫', onclick: () => removePicked(list, reload) }, 'Delete…') : null,
  );
}

/** The right-click menu on a design that is picked with others. */
export function pickedMenu(at, designs, reload) {
  const list = chosen(designs);
  const archived = list.every((d) => d.archived);
  const n = list.length;
  menu(at, [
    { label: archived ? `Restore ${count(n, 'design')}` : `Archive ${count(n, 'design')}`, run: () => archive(list, !archived, reload) },
    { label: `Remove ${count(n, 'design')} from list`, run: () => forget(list, reload) },
    list.some((d) => !d.missing) && '-',
    list.some((d) => !d.missing) && { label: `Delete ${count(n, 'design')}…`, kbd: '⌫', danger: true, run: () => removePicked(list, reload) },
  ]);
}
