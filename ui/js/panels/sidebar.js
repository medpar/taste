import { api, load } from '../api.js';
import { canEdit } from '../cloud.js';
import { attempt, h, menu, mount, toast } from '../dom.js';
import { record } from '../history.js';
import { icon } from '../icons.js';
import { S, emit, isLivePage, on, openCountInPage, setPage, shortTitle } from '../store.js';
import { renderKit } from './kit.js';
import { isFolded, patchOutlineSelection, screensSection, sectionHead } from './outline.js';
import { renderTokens } from './tokens/list.js';
import { openInNewTab } from './tabs.js';
import { liveHead, signInRows } from './live.js';
import { rowButton } from './side-keys.js';
import { fitRest, isSizing, sidePart, sideRule } from './side-parts.js';
import { lockPage } from '../canvas/arrange.js';

/** The left panel: the pages of the project, and what is on the one in view. */

let adding = false;

function addPage() {
  adding = true;
  render();
}

let renaming = null; // slug of the page whose name is being edited

/** The name field for a new page, or for renaming one. */
function pageInput(p) {
  const input = h('input.input.side-name', { placeholder: 'Page name', value: p?.title || '', 'aria-label': 'Page name', spellcheck: false });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    input.blur();
    adding = false;
    renaming = null;
    const title = input.value.trim();
    if (save && title && p && title !== p.title) {
      const old = p.title;
      if (await attempt(() => api('PATCH', '/api/pages', { page: p.slug, title }))) {
        record({ label: 'page rename', undo: () => api('PATCH', '/api/pages', { page: p.slug, title: old }), redo: () => api('PATCH', '/api/pages', { page: p.slug, title }) });
        await load().catch(() => {});
      }
    } else if (save && title && !p) {
      const r = await attempt(() => api('POST', '/api/pages', { title }));
      if (r) {
        let trash = null;
        record({ label: 'new page', undo: async () => (trash = await api('DELETE', '/api/pages', { page: r.page })), redo: () => api('POST', '/api/restore', trash) });
        await load().catch(() => {});
        setPage(r.page);
      }
    }
    render();
  };
  if (p) setTimeout(() => input.select());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  setTimeout(() => input.focus());
  return h('div', { style: { padding: '2px 8px 6px' } }, input);
}

async function removePage(p) {
  const trash = await attempt(() => api('DELETE', '/api/pages', { page: p.slug }));
  if (!trash) return;
  let rec = trash;
  record({ label: 'page delete', undo: () => api('POST', '/api/restore', rec), redo: async () => (rec = await api('DELETE', '/api/pages', { page: p.slug })) });
  if (S.page === p.slug) S.page = null;
  await load().catch(() => {});
  toast(`Page "${p.title}" deleted. ⌘Z brings it back`);
}

/** Saves a new page order and records the old one. */
async function reorder(slugs) {
  const before = S.pages.map((p) => p.slug);
  if (slugs.join() === before.join()) return;
  if (!(await attempt(() => api('PUT', '/api/pages', { order: slugs })))) return;
  record({ label: 'page order', undo: () => api('PUT', '/api/pages', { order: before }), redo: () => api('PUT', '/api/pages', { order: slugs }) });
  await load().catch(() => {});
}

function pageMenu(e, p) {
  e.preventDefault();
  if (!canEdit()) return;
  const slugs = S.pages.map((x) => x.slug);
  const i = slugs.indexOf(p.slug);
  const move = (to) => {
    const next = slugs.filter((s) => s !== p.slug);
    next.splice(to, 0, p.slug);
    reorder(next);
  };
  menu({ x: e.clientX, y: e.clientY }, [
    p.slug !== S.page ? { label: 'Open in new tab', kbd: '⌘-click', run: () => openInNewTab(p.slug) } : null,
    p.slug !== S.page ? '-' : null,
    { label: 'Rename', run: () => ((renaming = p.slug), render()) },
    { label: 'Move up', run: () => move(i - 1), disabled: i === 0 },
    { label: 'Move down', run: () => move(i + 1), disabled: i === slugs.length - 1 },
    { label: p.locked ? 'Unlock page' : 'Lock page', run: () => lockPage(p, !p.locked) },
    '-',
    { label: 'Delete page', danger: true, run: () => removePage(p), disabled: S.pages.length < 2 },
  ]);
}

let dragging = null;

/** Rows of pages, with a separator above a page that asks for one, except at the top of its list. */
const pageRows = (list, label, live) =>
  h('div.rows', { role: 'list', 'aria-label': label }, list.map((p, i) => [p.divider && i > 0 ? h('div.side-divider', { role: 'separator' }) : null, pageRow(p, live)]));

function pageRow(p, live = false) {
  if (renaming === p.slug) return pageInput(p);
  const open = openCountInPage(p.slug);
  return h(
    'button.row',
    {
      'data-page': p.slug,
      'aria-current': String(p.slug === S.page),
      draggable: true,
      title: p.slug === S.page ? null : '⌘-click opens it in a new tab',
      onclick: (e) => (e.metaKey || e.ctrlKey ? openInNewTab(p.slug) : setPage(p.slug)),
      onauxclick: (e) => e.button === 1 && openInNewTab(p.slug),
      ondblclick: () => canEdit() && ((renaming = p.slug), render()),
      oncontextmenu: (e) => pageMenu(e, p),
      ondragstart: (e) => {
        dragging = p.slug;
        e.dataTransfer.effectAllowed = 'move';
      },
      ondragover: (e) => {
        if (!dragging || dragging === p.slug) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.dataset.drop = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
      },
      ondragleave: (e) => delete e.currentTarget.dataset.drop,
      ondrop: (e) => {
        e.preventDefault();
        const where = e.currentTarget.dataset.drop;
        delete e.currentTarget.dataset.drop;
        const next = S.pages.map((x) => x.slug).filter((s) => s !== dragging);
        next.splice(next.indexOf(p.slug) + (where === 'after' ? 1 : 0), 0, dragging);
        dragging = null;
        reorder(next);
      },
      ondragend: () => (dragging = null),
    },
    h('span.twisty'),
    h('span.row-glyph', {}, icon(p.icon || (live ? 'live' : 'page'), 14)),
    h('span.row-name', { title: p.title }, shortTitle(p, live)),
    p.locked ? h('span.row-locked', { title: 'Locked: nothing on it moves or changes on the canvas. Right-click to unlock.' }, icon('padlock', 12)) : null,
    S.working.some((id) => id.startsWith(p.slug + '/')) ? h('span.is-busy', { title: 'An agent is working here' }) : null,
    open ? h('span.row-count.has-open', { title: `${open} open comments` }, String(open)) : h('span.row-count', {}, String(p.items.length)),
    h('span.row-check', {}, p.slug === S.page ? icon('check', 14) : null),
  );
}

/** Design (pages and layers), Components or Tokens, as the tabs at the top of Paper's left panel. */
export function setSide(tab) {
  S.side = tab;
  emit('side');
}

function sideTabs() {
  const tab = (id, label, key) => h('button', { 'aria-pressed': String(S.side === id), title: `${label}  ${key}`, onclick: () => setSide(id) }, label);
  return h('div.side-tabs', {}, h('div.seg', { role: 'group', 'aria-label': 'Left panel' }, tab('design', 'Design', '⌥1'), tab('components', 'Components', '⌥2'), tab('tokens', 'Tokens', '⌥3')));
}

let scheduled = false;
let needsFull = false;
let lastRenderedSide = null;
let lastRenderedPage = null;

function schedule(full = true) {
  if (full) needsFull = true;
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    const fullNow = needsFull;
    needsFull = false;
    if (!fullNow && S.side === 'design' && lastRenderedSide === 'design' && lastRenderedPage === S.page && patchOutlineSelection(document.getElementById('left'))) {
      return;
    }
    render();
  });
}

function render() {
  const left = document.getElementById('left');
  if (isSizing()) return; // it is drawn again when the line is let go
  // A name being typed is not redrawn away: the field would lose its text and the focus.
  if (left.contains(document.activeElement) && document.activeElement.matches('.side-name')) return;
  // Keep the scroll position of the item list, and the row that has the focus, across redraws.
  const held = left.contains(document.activeElement) ? document.activeElement.closest('.row') : null;
  const scrollTop = left.querySelector('.side-scroll')?.scrollTop || 0;
  const heldRule = left.contains(document.activeElement) ? document.activeElement.dataset.sizes : null;
  const partTops = [...left.querySelectorAll('.side-part')].map((el) => [el.dataset.part, el.scrollTop]);
  const moved = lastRenderedPage !== S.page || lastRenderedSide !== S.side;
  lastRenderedSide = S.side;
  lastRenderedPage = S.page;
  if (S.side === 'components') return mount(left, sideTabs(), ...[renderKit()].flat());
  if (S.side === 'tokens') {
    const typing = document.activeElement?.classList.contains('tk-search') ? document.activeElement.selectionStart : null;
    mount(left, sideTabs(), ...renderTokens().filter(Boolean));
    const list = left.querySelector('.side-scroll');
    if (list) list.scrollTop = scrollTop;
    if (typing != null) left.querySelector('.tk-search')?.focus(), left.querySelector('.tk-search')?.setSelectionRange(typing, typing);
    return;
  }
  // Designs first; pages of live screens, which show the running app, in a section of their own.
  const live = [];
  const designs = [];
  for (const p of S.pages) (isLivePage(p) ? live : designs).push(p);
  const pagesOpen = !isFolded('pages') || adding;
  const liveOpen = live.length > 0 && !isFolded('live');
  mount(
    left,
    sideTabs(),
    sectionHead('pages', 'Pages', render, canEdit() && h('button.icon-btn', { title: 'New page', 'aria-label': 'New page', onclick: addPage }, icon('plus'))),
    pagesOpen ? sidePart('pages', !isFolded('pages') ? pageRows(designs, 'Pages', false) : null, adding ? pageInput(null) : null) : null,
    live.length ? sideRule(pagesOpen && 'pages', render) : null,
    live.length ? sectionHead('live', 'Live app', render, liveHead(!liveOpen)) : null,
    liveOpen ? sidePart('live', signInRows(), pageRows(live, 'Live app', true)) : null,
    sideRule(!isFolded('screens') && (liveOpen ? 'live' : pagesOpen && 'pages'), render),
    ...screensSection(render),
  );
  fitRest();
  for (const [id, top] of partTops) {
    const el = left.querySelector(`.side-part[data-part="${id}"]`);
    if (el) el.scrollTop = top;
  }
  // The page you go to is in view in its list.
  if (moved) left.querySelector('.side-part .row[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  const scroller = left.querySelector('.side-scroll');
  if (scroller) scroller.scrollTop = scrollTop;
  if (heldRule) left.querySelector(`[data-sizes="${heldRule}"]`)?.focus({ preventScroll: true });
  else if (held?.dataset.page) rowButton('data-page', held.dataset.page)?.focus({ preventScroll: true });
  else if (held?.dataset.id) rowButton('data-id', held.dataset.id)?.focus({ preventScroll: true });
  left.querySelector('.layer.is-picked')?.scrollIntoView({ block: 'nearest' });
}

export function initSidebar() {
  on('state side', () => schedule(true));
  on('page layers working live', () => S.side === 'design' && schedule(true));
  on('sel element', () => S.side === 'design' && schedule(false));
  on('kit', () => S.side === 'components' && schedule(true));
  on('tokens theme', () => S.side === 'tokens' && schedule(true));
  render();
}
