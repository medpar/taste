import { copy, h } from '../dom.js';
import { icon } from '../icons.js';
import { S, allItems, emit, select, setPage } from '../store.js';
import { reveal } from '../canvas/view.js';

/**
 * The Components tab of the left panel: the project's kit (taste/kit), with
 * what each component is for, where it is linked in the codebase, and the
 * screens that use it.
 */

let query = '';
let open = null; // name of the component shown open

function goTo(id) {
  const slug = id.split('/')[0];
  if (slug !== S.page) setPage(slug);
  requestAnimationFrame(() => (select([id]), reveal([id])));
}

/** A path that wraps after its slashes rather than inside a name. */
const pathText = (p) => p.split('/').flatMap((part, i, all) => (i < all.length - 1 ? [part + '/', h('wbr')] : [part]));

function detail(c) {
  const screens = c.screens.map((id) => allItems().find((i) => i.id === id)).filter(Boolean);
  const link = c.link?.importSource || c.link?.filePath;
  const named = c.link?.exportName && c.link.exportName !== 'default' ? c.link.exportName : null;
  const line = link ? `import ${named ? `{ ${named} }` : c.name} from '${link.replace(/\.[jt]sx?$/, '')}';` : '';
  return h(
    'div.kit-detail',
    {},
    c.about ? h('p', {}, c.about) : null,
    // `file` is relative to taste/, such as kit/Badge.tsx.
    h('button.kit-path.mono', { title: 'Copy the path', onclick: () => copy(`taste/${c.file}`, 'Path copied') }, pathText(`taste/${c.file}`)),
    link
      ? h(
          'div.kit-line',
          {},
          h('span', {}, 'In code'),
          h('button.kit-code', { title: `Copy: ${line}`, onclick: () => copy(line, 'Import copied') }, h('b', {}, named || 'Default export'), h('span.mono', {}, pathText(c.link.filePath || link))),
        )
      : h('div.kit-line', {}, h('span', {}, 'In code'), h('span', { title: 'Your agent links it with taste_component_link, or in taste/kit/links.json.' }, 'Not linked')),
    screens.length
      ? h('div.kit-uses', {}, h('span', {}, `Used on ${screens.length} ${screens.length === 1 ? 'screen' : 'screens'}`), screens.map((it) => h('button.row', { onclick: () => goTo(it.id), title: `taste/pages/${it.id}` }, h('span.row-glyph', {}, icon('frame', 14)), h('span.row-name', {}, it.title))))
      : h('div.kit-line', {}, h('span', {}, 'Not used on any screen yet')),
  );
}

export function renderKit() {
  const list = S.components;
  if (!list.length) return h('div.empty', {}, h('b', {}, 'No components yet'), 'Components live in taste/kit as .tsx files. JSX screens import them, and agents can write them with taste_write_component.');
  const search = h('input.input', { type: 'search', placeholder: 'Find a component', value: query, 'aria-label': 'Find a component', spellcheck: false, 'data-redraw': '1' });
  const rows = h('div.rows');
  const draw = () => {
    const q = query.trim().toLowerCase();
    const shown = list.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.about || '').toLowerCase().includes(q));
    rows.replaceChildren(
      ...(shown.length
        ? shown.flatMap((c) => [
            h(
              'button.row.kit-row',
              { 'aria-expanded': String(open === c.name), onclick: () => ((open = open === c.name ? null : c.name), emit('kit')) },
              h('span.row-glyph', {}, icon('component', 14)),
              h('span.row-name', {}, c.name),
              h('span.row-count', { title: `Used ${c.uses} times` }, c.uses ? String(c.uses) : ''),
            ),
            open === c.name ? detail(c) : null,
          ]).filter(Boolean)
        : [h('div.empty', {}, 'No component matches.')]),
    );
  };
  search.addEventListener('input', () => ((query = search.value), draw()));
  search.addEventListener('keydown', (e) => e.stopPropagation());
  draw();
  return [h('div.side-head', {}, `${list.length} ${list.length === 1 ? 'component' : 'components'}`), h('div.kit-search', {}, search), h('div.side-scroll', {}, rows)];
}
