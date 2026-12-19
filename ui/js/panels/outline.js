import { api, load } from '../api.js';
import { attempt, h } from '../dom.js';
import { icon } from '../icons.js';
import { S, commentsOf, isFrame, items, select } from '../store.js';
import { itemMenu } from '../canvas/menus.js';
import { fitAll, reveal } from '../canvas/view.js';
import { hasLayers, layersOf, layersShown, toggleLayers } from './layers.js';

/**
 * The parts of the left panel that fold, as Paper's do: a section head with
 * a chevron, and the screens on the page, each with a chevron that shows its
 * layers.
 */

const GLYPH = { html: 'html', jsx: 'jsx', live: 'live', image: 'image', note: 'note' };
const KEY = 'taste.side.folded';
const folded = new Set(JSON.parse(localStorage.getItem(KEY) || '[]'));

export const isFolded = (id) => folded.has(id);

/** A section head: its name folds the section; `extra` holds its buttons. */
export function sectionHead(id, label, redraw, ...extra) {
  const open = !folded.has(id);
  const fold = () => {
    open ? folded.add(id) : folded.delete(id);
    localStorage.setItem(KEY, JSON.stringify([...folded]));
    redraw();
  };
  return h(
    'div.side-head',
    {},
    h('button.side-title', { 'aria-expanded': String(open), title: open ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`, onclick: fold }, h('span.twisty', { class: open ? 'is-open' : '' }, icon('chevron', 12)), label),
    ...extra,
  );
}

async function tidyUp() {
  const r = await attempt(() => api('POST', '/api/tidy', { page: S.page }));
  if (!r) return;
  await load().catch(() => {});
  fitAll();
}

function screenRow(it) {
  const n = commentsOf(it.id).filter((c) => c.status === 'open').length;
  const open = layersShown(it);
  return [
    h(
      'div.row',
      {
        class: S.sel.includes(it.id) ? 'is-selected' : '',
        oncontextmenu: (e) => {
          e.preventDefault();
          if (!S.sel.includes(it.id)) select([it.id]);
          itemMenu(e);
        },
      },
      hasLayers(it)
        ? h('button.twisty', { class: open ? 'is-open' : '', 'aria-expanded': String(open), 'aria-label': open ? 'Hide layers' : 'Show layers', title: open ? 'Hide layers' : 'Show layers', onclick: () => toggleLayers(it) }, icon('chevron', 12))
        : h('span.twisty'),
      h(
        'button.row-main',
        {
          title: `taste/pages/${it.id}`,
          onclick: (e) => {
            select(e.shiftKey ? [...new Set([...S.sel, it.id])] : [it.id]);
            reveal([it.id]);
          },
        },
        h('span.row-glyph', {}, icon(GLYPH[it.kind] || 'html', 14)),
        h('span.row-name', {}, it.title),
        it.changed ? h('span.row-dot', { title: 'Changed since the last sync' }) : null,
        n ? h('span.row-count.has-open', { title: `${n} open comment${n > 1 ? 's' : ''}` }, String(n)) : null,
      ),
    ),
    open ? layersOf(it) : null,
  ];
}

/** “On this page”: the screens, references and notes of the page in view. */
export function screensSection(redraw) {
  const list = items();
  const tidy = list.filter(isFrame).length > 1 ? h('button.icon-btn', { title: 'Tidy up: lay the screens out in rows', 'aria-label': 'Tidy up screens', onclick: tidyUp }, icon('tidy')) : null;
  return [
    sectionHead('screens', 'On this page', redraw, tidy),
    folded.has('screens')
      ? null
      : h('div.side-scroll', {}, list.length ? h('div.rows', { role: 'list', 'aria-label': 'On this page' }, list.map(screenRow)) : h('div.empty', {}, 'Nothing here yet. Press F to draw a screen, or paste an image.')),
  ];
}
