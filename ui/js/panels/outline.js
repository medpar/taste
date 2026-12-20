import { api, load } from '../api.js';
import { canEdit } from '../cloud.js';
import { attempt, h } from '../dom.js';
import { icon } from '../icons.js';
import { S, commentsOf, isFrame, items, select } from '../store.js';
import { itemMenu } from '../canvas/menus.js';
import { renameTo } from '../canvas/actions.js';
import { fitAll, reveal } from '../canvas/view.js';
import { hasLayers, layersOf, layersShown, toggleLayers } from './layers.js';
import { lockItems } from '../canvas/arrange.js';

/**
 * The parts of the left panel that fold, as Paper's do: a section head with
 * a chevron, and the screens on the page, each with a chevron that shows its
 * layers.
 */

const GLYPH = { html: 'html', jsx: 'jsx', live: 'live', image: 'image', note: 'note' };
const KEY = 'taste.side.folded';
const DEFAULT_FOLDED = new Set(['live']);
const readPrefs = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (Array.isArray(raw)) return new Map(raw.map((id) => [id, true]));
    if (raw && typeof raw === 'object') return new Map(Object.entries(raw));
  } catch {}
  return new Map();
};
const prefs = readPrefs();

export const isFolded = (id) => (prefs.has(id) ? !!prefs.get(id) : DEFAULT_FOLDED.has(id));

/** A section head: its name folds the section; `extra` holds its buttons. */
export function sectionHead(id, label, redraw, ...extra) {
  const open = !isFolded(id);
  const fold = () => {
    prefs.set(id, open);
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(prefs)));
    } catch {}
    redraw();
  };
  return h(
    'div.side-head',
    {},
    h('button.side-title', { 'aria-expanded': String(open), title: open ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`, onclick: fold }, h('span.twisty', { class: open ? 'is-open' : '' }, icon('chevron', 12)), label),
    ...extra,
  );
}

let renaming = null;

/** The screen's name as a field, from a double-click on its row. Enter keeps it, Escape leaves it. */
function nameField(it, redraw) {
  const input = h('input.row-input.side-name', { value: it.title, 'aria-label': 'Screen name', spellcheck: false });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    renaming = null;
    input.blur();
    const title = input.value.trim();
    if (save && title && title !== it.title) {
      const id = await renameTo(it, title);
      await load().catch(() => {});
      if (id) select([id]);
    }
    redraw();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  requestAnimationFrame(() => (input.focus(), input.select()));
  return input;
}

async function tidyUp() {
  const r = await attempt(() => api('POST', '/api/tidy', { page: S.page }));
  if (!r) return;
  await load().catch(() => {});
  fitAll();
}

function screenRow(it, redraw) {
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
          if (canEdit()) itemMenu(e);
        },
      },
      hasLayers(it)
        ? h('button.twisty', { class: open ? 'is-open' : '', 'aria-expanded': String(open), 'aria-label': open ? 'Hide layers' : 'Show layers', title: open ? 'Hide layers' : 'Show layers', onclick: () => toggleLayers(it) }, icon('chevron', 12))
        : h('span.twisty'),
      h(
        renaming === it.id ? 'div.row-main' : 'button.row-main',
        {
          title: renaming === it.id ? null : `${it.title}: taste/pages/${it.id}. Double-click to rename.`,
          onclick: (e) => {
            select(e.shiftKey ? [...new Set([...S.sel, it.id])] : [it.id]);
            reveal([it.id]);
          },
          ondblclick: () => {
            if (it.kind === 'note' || !canEdit()) return;
            renaming = it.id;
            redraw();
          },
        },
        h('span.row-glyph', {}, icon(GLYPH[it.kind] || 'html', 14)),
        renaming === it.id ? nameField(it, redraw) : h('span.row-name', {}, it.title),
        S.working.includes(it.id) ? h('span.is-busy', { title: 'An agent is working here' }) : null,
        it.changed ? h('span.row-dot', { title: 'Changed since the last sync' }) : null,
        n ? h('span.row-count.has-open', { title: `${n} open comment${n > 1 ? 's' : ''}` }, String(n)) : null,
      ),
      canEdit() ? h('button.row-lock', { class: it.locked ? 'is-on' : '', title: it.locked ? 'Unlock  ⇧⌘L' : 'Lock: keep it from moving or changing on the canvas  ⇧⌘L', 'aria-label': it.locked ? `Unlock ${it.title}` : `Lock ${it.title}`, 'aria-pressed': String(!!it.locked), onclick: () => lockItems([it], !it.locked) }, icon(it.locked ? 'padlock' : 'lock-open', 12)) : null,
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
    isFolded('screens')
      ? null
      : h('div.side-scroll', {}, list.length ? h('div.rows', { role: 'list', 'aria-label': 'On this page' }, list.map((it) => screenRow(it, redraw))) : h('div.empty', {}, 'Nothing here yet. Press F to draw a screen, or paste an image.')),
  ];
}
