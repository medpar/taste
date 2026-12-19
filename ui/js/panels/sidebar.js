import { api, load } from '../api.js';
import { attempt, h, mount } from '../dom.js';
import { icon } from '../icons.js';
import { S, commentsOf, isFrame, items, on, select, setPage } from '../store.js';
import { fitAll, reveal } from '../canvas/view.js';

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

function pageInput() {
  const input = h('input.input', { placeholder: 'Page name', 'aria-label': 'Page name', spellcheck: false });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    adding = false;
    const title = input.value.trim();
    if (save && title) {
      const r = await attempt(() => api('POST', '/api/pages', { title }));
      if (r) {
        await load().catch(() => {});
        setPage(r.page);
      }
    }
    render();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  setTimeout(() => input.focus());
  return h('div', { style: { padding: '2px 8px 6px' } }, input);
}

function render() {
  const left = document.getElementById('left');
  const open = (list) => list.filter((c) => c.status === 'open').length;
  mount(
    left,
    h('div.side-head', {}, 'Pages', h('button.icon-btn', { title: 'New page', 'aria-label': 'New page', onclick: addPage }, icon('plus'))),
    h(
      'div.rows',
      {},
      S.pages.map((p) => {
        const n = open(S.comments.filter((c) => c.item.startsWith(p.slug + '/')));
        return h(
          'button.row',
          { 'aria-current': String(p.slug === S.page), onclick: () => setPage(p.slug) },
          h('span.row-name', {}, p.title),
          n ? h('span.row-count.has-open', { title: `${n} open comments` }, String(n)) : h('span.row-count', {}, String(p.items.length)),
        );
      }),
    ),
    adding ? pageInput() : null,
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
              return h(
                'button.row',
                {
                  class: S.sel.includes(it.id) ? 'is-selected' : '',
                  title: `taste/pages/${it.id}`,
                  onclick: (e) => {
                    select(e.shiftKey ? [...new Set([...S.sel, it.id])] : [it.id]);
                    reveal([it.id]);
                  },
                },
                h('span.row-glyph', {}, icon(GLYPH[it.kind] || 'html')),
                h('span.row-name', {}, it.title),
                it.changed ? h('span.row-dot', { title: 'Changed since the last sync' }) : null,
                n ? h('span.row-count.has-open', { title: `${n} open comments` }, String(n)) : null,
              );
            }),
          )
        : h('div.empty', {}, 'Nothing here yet.'),
    ),
  );
}

export function initSidebar() {
  on('state page sel', render);
  render();
}
