import { canEdit } from '../cloud.js';
import { add, h } from '../dom.js';
import { S, emit, isLocked, on } from '../store.js';
import { setClasses } from '../canvas/edit.js';
import * as frames from '../canvas/frames.js';
import { refresh as refreshTokens, tokenData } from './tokens/model.js';
import { GROUP, parseStyle, section, setNamed } from './design/fields.js';
import { flexSection, layoutSection, positionChecks } from './design/layout.js';
import { blendingSection, borderSection, filtersSection, outlineSection, radiusSection, shadowSections } from './design/paint.js';
import { fillSection } from './design/fill.js';
import { exportSection, selectionColors, textStrokeSection, typographySection } from './design/text.js';
import { computedSections } from './design/computed.js';

/**
 * The design panel of a picked element, laid out the way Paper lays it out:
 * layout, flex, position, radius, blending, fill (colours, gradients,
 * images, noise and shaders), outline, border, shadows, layer and background
 * effects, typography and text stroke, the colours used inside, and export. A change shows
 * in the screen at once and is written to the element's style in the draft
 * (HTML or JSX). Token names are offered in every field.
 */

const GROUPS = [...new Set(Object.values(GROUP))];
let listHost = null;
let listVer = null;

function syncLists() {
  const data = tokenData();
  const ver = data ? `${data.version}:${data.tokens.length}` : 'empty';
  if (listHost && listVer === ver) return;
  listVer = ver;
  if (!listHost) {
    listHost = h('div', { id: 'st-lists', hidden: true });
    document.body.append(listHost);
  }
  const byGroup = new Map(GROUPS.map((g) => [g, []]));
  for (const t of data?.tokens || []) {
    const arr = byGroup.get(t.group);
    if (arr) arr.push(t);
  }
  const frag = document.createDocumentFragment();
  for (const g of GROUPS) {
    const dl = h('datalist', { id: `tokens-${g}` });
    for (const t of byGroup.get(g)) dl.append(h('option', { value: `var(${t.name})` }, t.value));
    frag.append(dl);
  }
  listHost.replaceChildren(frag);
}

on('tokens', syncLists);

async function allTokens() {
  let d = tokenData();
  if (!d) {
    await refreshTokens();
    d = tokenData();
  }
  return d?.tokens || [];
}

const TEXT_TAGS = /^(p|h[1-6]|span|a|label|button|li|td|th|strong|em|small|b|i|blockquote|figcaption|dt|dd|code|pre)$/;

/** The panel for the picked element. Live screens get a read-only list instead. */
export function styleBlock(it, el) {
  syncLists();
  const editable = canEdit() && (it.kind === 'html' || it.kind === 'jsx') && el.node?.src?.at != null && !isLocked(it);
  const st = el.styles || {};
  const own = parseStyle(el.node?.inline || '');
  const block = h('div.dp');
  // The colours used inside the element and the tokens holding them: read once, for the colour rows and the list.
  const colors = allTokens()
    .then((all) => frames.colors(it.id, el.i, all.filter((t) => t.group === 'color').map((t) => t.name)))
    .then((r) => r?.colors || []);
  setNamed(colors.then((list) => new Map(list.filter((c) => c.tokens.length).map((c) => [c.value, c.tokens[0]]))));
  const textual = el.node?.text != null || TEXT_TAGS.test(el.anchor?.tag || '');
  if (!editable) {
    // Why it is read-only comes first, then its styles, grouped and without the values every element has.
    const by = el.node?.component?.split(' < ')[0];
    add(
      block,
      h('p.st-note.is-lead', {}, !canEdit() ? 'This link can comment, not edit: the styles are here to read and copy.' : isLocked(it) ? 'This screen is locked, so its styles are here to read and copy. Unlock it to change them.' : it.kind === 'live' ? 'The running app, read only. Fork the screen to a draft to change it here.' : by ? ['Drawn by ', h('b', {}, by), '. Change its props in the screen file, or the component in ', h('span.mono', {}, `taste/kit/${by}`), '.'] : 'Not written in the screen file, so read only.'),
      ...computedSections(st, { textual }),
      section('Selection colours', selectionColors(it, el, colors)),
      exportSection(it, el),
    );
    return block;
  }
  // Toggles inside a section (per side, per corner) draw the panel again.
  const rerender = () => emit('element');
  add(
    block,
    layoutSection(el, st, own),
    flexSection(el, st, own, rerender),
    positionChecks(st),
    radiusSection(st, own, rerender),
    blendingSection(st, own),
    fillSection(st, own, el, { textual }),
    outlineSection(st, own),
    borderSection(st, own),
    ...shadowSections(st, own),
    ...filtersSection(st),
    textual ? typographySection(st, own) : null,
    textual ? textStrokeSection(st, own) : null,
    section('Selection colours', selectionColors(it, el, colors)),
    exportSection(it, el),
  );
  const classes = h('input.dp-input', { value: el.node?.classes || '', spellcheck: false, 'aria-label': 'Classes', placeholder: 'No classes' });
  classes.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Enter' && classes.blur()));
  classes.addEventListener('change', () => setClasses(classes.value));
  add(block, section('Classes', h('label.dp-field.is-wide', {}, classes)), h('p.st-note', {}, 'Changes are written to the screen file as inline styles. Ask your agent to fold them into tokens and classes.'));
  return block;
}
