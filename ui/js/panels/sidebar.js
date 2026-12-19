import { api, load } from '../api.js';
import { attempt, h, menu, mount, toast } from '../dom.js';
import { record } from '../history.js';
import { icon } from '../icons.js';
import { S, commentsOf, emit, isFrame, items, on, select, setPage } from '../store.js';
import { itemMenu } from '../canvas/menus.js';
import { fitAll, reveal } from '../canvas/view.js';
import { renderKit } from './kit.js';
import { layersOf } from './layers.js';
import { briefBlock } from './brief.js';
import { renderTokens } from './tokens/list.js';

/** The left panel: the pages of the project, and what is on the one in view. */

const GLYPH = { html: 'html', jsx: 'jsx', live: 'live', image: 'image', note: 'note' };
let adding = false;

function addPage() {
  adding = true;
  render();
}

async function tidyUp() {
  const r = await attempt(() => api('POST', '/api/tidy', { page: S.page }));
  if (!r) return;
  await load().catch(() => {});
  fitAll();
}

let renaming = null; // slug of the page whose name is being edited

/** The name field for a new page, or for renaming one. */
function pageInput(p) {
  const input = h('input.input', { placeholder: 'Page name', value: p?.title || '', 'aria-label': 'Page name', spellcheck: false });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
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
  const slugs = S.pages.map((x) => x.slug);
  const i = slugs.indexOf(p.slug);
  const move = (to) => {
    const next = slugs.filter((s) => s !== p.slug);
    next.splice(to, 0, p.slug);
    reorder(next);
  };
  menu({ x: e.clientX, y: e.clientY }, [
    { label: 'Rename', run: () => ((renaming = p.slug), render()) },
    { label: 'Move up', run: () => move(i - 1), disabled: i === 0 },
    { label: 'Move down', run: () => move(i + 1), disabled: i === slugs.length - 1 },
    '-',
    { label: 'Delete page', danger: true, run: () => removePage(p), disabled: S.pages.length < 2 },
  ]);
}

let dragging = null;

function pageRow(p) {
  if (renaming === p.slug) return pageInput(p);
  const open = S.comments.filter((c) => c.status === 'open' && c.item.startsWith(p.slug + '/')).length;
  return h(
    'button.row',
    {
      'aria-current': String(p.slug === S.page),
      draggable: true,
      onclick: () => setPage(p.slug),
      ondblclick: () => ((renaming = p.slug), render()),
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
    h('span.row-glyph', {}, icon(p.icon || 'page', 14)),
    h('span.row-name', {}, p.title),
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

function render() {
  const left = document.getElementById('left');
  const open = (list) => list.filter((c) => c.status === 'open').length;
  // Keep the scroll position of the item list across redraws.
  const scrollTop = left.querySelector('.side-scroll')?.scrollTop || 0;
  if (S.side === 'components') return mount(left, sideTabs(), ...[renderKit()].flat());
  if (S.side === 'tokens') {
    const typing = document.activeElement?.classList.contains('tk-search') ? document.activeElement.selectionStart : null;
    mount(left, sideTabs(), ...renderTokens().filter(Boolean));
    const list = left.querySelector('.side-scroll');
    if (list) list.scrollTop = scrollTop;
    if (typing != null) left.querySelector('.tk-search')?.focus(), left.querySelector('.tk-search')?.setSelectionRange(typing, typing);
    return;
  }
  mount(
    left,
    sideTabs(),
    h('div.side-head', {}, 'Pages', h('button.icon-btn', { title: 'New page', 'aria-label': 'New page', onclick: addPage }, icon('plus'))),
    h('div.rows', { role: 'list', 'aria-label': 'Pages' }, S.pages.map((p) => [p.divider ? h('div.side-divider', { role: 'separator' }) : null, pageRow(p)])),
    adding ? pageInput(null) : null,
    h('div.side-rule'),
    briefBlock(),
    h('div.side-rule'),
    h(
      'div.side-head',
      {},
      'On this page',
      items().filter(isFrame).length > 1 ? h('button.icon-btn', { title: 'Tidy up: lay the screens out in rows', 'aria-label': 'Tidy up screens', onclick: tidyUp }, icon('tidy')) : null,
    ),
    h(
      'div.side-scroll',
      {},
      items().length
        ? h(
            'div.rows',
            {},
            items().map((it) => {
              const n = open(commentsOf(it.id));
              const alone = S.sel.length === 1 && S.sel[0] === it.id;
              return [
                h(
                  'button.row',
                  {
                    class: S.sel.includes(it.id) ? 'is-selected' : '',
                    title: `taste/pages/${it.id}`,
                    onclick: (e) => {
                      select(e.shiftKey ? [...new Set([...S.sel, it.id])] : [it.id]);
                      reveal([it.id]);
                    },
                    oncontextmenu: (e) => {
                      e.preventDefault();
                      if (!S.sel.includes(it.id)) select([it.id]);
                      itemMenu(e);
                    },
                  },
                  h('span.row-glyph', {}, icon(GLYPH[it.kind] || 'html')),
                  h('span.row-name', {}, it.title),
                  it.changed ? h('span.row-dot', { title: 'Changed since the last sync' }) : null,
                  n ? h('span.row-count.has-open', { title: `${n} open comments` }, String(n)) : null,
                ),
                alone && isFrame(it) ? layersOf(it) : null,
              ];
            }),
          )
        : h('div.empty', {}, 'Nothing here yet.'),
    ),
  );
  const scroller = left.querySelector('.side-scroll');
  if (scroller) scroller.scrollTop = scrollTop;
  left.querySelector('.layer.is-picked')?.scrollIntoView({ block: 'nearest' });
}

export function initSidebar() {
  on('state page sel layers element side kit brief', render);
  on('tokens theme', () => S.side === 'tokens' && render());
  render();
}
