import { h } from '../dom.js';
import { S, isLocked, item, items, select } from '../store.js';
import { commitBoxes, renameTo, setNoteText } from './actions.js';
import { bounds, cam, fit, heading, stageBox, viewRect } from './camera.js';
import { setElement } from './edit.js';
import * as frames from './frames.js';
import { place } from './items.js';
import { fitNote, saveGrown } from './notefit.js';
import { elOf, rectsOf, stageEl } from './stage.js';

/** Modes of the canvas (using a screen, renaming, editing a note) and the commands panels and keys call. */

let hintEl = null;

export function setHint(...content) {
  hintEl?.remove();
  hintEl = null;
  if (content.length) stageEl().append((hintEl = h('div.hint', {}, content)));
  return hintEl;
}

export { interact, leaveInteract } from './preview.js';

export function rename(it) {
  const el = elOf(it.id);
  if (!el || el._label.querySelector('input')) return;
  const input = h('input', { value: it.title, 'aria-label': 'Name', spellcheck: false });
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    input.replaceWith(el._name);
    if (!save || !title || title === it.title) return;
    el._name.textContent = title;
    const id = await renameTo(it, title);
    if (id) select([id]);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  el._name.replaceWith(input);
  input.select();
}

export function editNote(it) {
  const el = elOf(it.id);
  const t = el?._text;
  if (!t || t.isContentEditable) return;
  t.contentEditable = 'plaintext-only';
  t.focus();
  getSelection().selectAllChildren(t);
  getSelection().collapseToEnd();
  const key = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') t.blur();
  };
  const grow = () => fitNote(el, it) && saveGrown(it);
  t.addEventListener('keydown', key);
  t.addEventListener('input', grow);
  t.addEventListener(
    'blur',
    () => {
      t.removeEventListener('keydown', key);
      t.removeEventListener('input', grow);
      t.removeAttribute('contenteditable');
      const text = t.innerText.replace(/\n$/, '');
      if (text !== it.text) setNoteText(it, text);
    },
    { once: true },
  );
}

/* ---------- commands the panels and keys call ---------- */

/** Brings items into view, only moving the camera when they are not already comfortably on screen. */
export function reveal(ids, { force = false } = {}) {
  const list = ids.map(item).filter(Boolean);
  const b = bounds(list);
  if (!b) return;
  const v = viewRect();
  const inside = b.x >= v.x && b.y >= v.y - 40 / cam.z && b.x + b.w <= v.x + v.w && b.y + Math.min(b.h, v.h * 0.6) <= v.y + v.h;
  const readable = b.w * cam.z >= 260;
  if (force || !inside || !readable) fit({ ...b, h: Math.min(b.h, b.w * 1.1) }, { max: 1 });
}

export const fitAll = () => fit(bounds(items()));
export const fitSelection = () => fit(bounds(S.sel.map(item).filter(Boolean)) || bounds(items()), { max: 2 });

/** Arrow keys move the selection; a burst of presses is saved, and undone, as one move. */
export function nudge(dx, dy) {
  const list = S.sel.map(item).filter((it) => it && !isLocked(it));
  if (!list.length) return;
  if (!nudge.before || nudge.ids !== S.sel.join()) {
    nudge.before = list.map((it) => ({ x: it.x, y: it.y, w: it.w, h: it.h, z: it.z || 0 }));
    nudge.ids = S.sel.join();
  }
  for (const it of list) {
    it.x += dx;
    it.y += dy;
    place(elOf(it.id), it);
  }
  S.busy = true;
  clearTimeout(nudge.t);
  nudge.t = setTimeout(() => {
    const before = nudge.before;
    nudge.before = null;
    commitBoxes(list, before, 'move');
  }, 350);
}

/** Where a new item goes: the middle of what is on screen. */
export function center() {
  const v = viewRect();
  return { x: v.x + v.w / 2, y: v.y + v.h / 2 };
}

/** Zooms in on one element of a screen and picks it: an agent pointing at something. `node` is @line:offset or a selector. */
export async function revealNode(id, node) {
  const it = item(id);
  if (!it) return;
  reveal([id]);
  const m = /^@?(\d+):(\d+)$/.exec(node.trim());
  const q = m ? { at: +m[2] } : { anchor: { selector: node, tag: '*' } };
  for (let n = 0; n < 20; n++) {
    const r = await frames.pickNode(id, q);
    if (r?.rect) {
      setElement(id, r);
      const [x, y, w, hgt] = r.rect;
      return fit({ x: it.x + x, y: it.y + y, w, h: hgt }, { max: 4, pad: 96 });
    }
    await new Promise((ok) => setTimeout(ok, 150));
  }
}

/** Below this zoom a screen is hard to read: a page too long to fit above it shows the part around the comment. */
const READABLE = 0.4;

/**
 * Shows the screen a comment is on: all of it, or its full width around the
 * comment when it is too long. The camera stays put when the screen and the
 * comment are already in view, so going through one screen's comments is still.
 */
export function revealComment(c) {
  const it = item(c.item);
  if (!it) return;
  const pad = 56;
  const stage = stageBox();
  const wide = Math.min(1, (stage.width - pad * 2) / it.w);
  const z = Math.max(Math.min(wide, (stage.height - pad * 2) / it.h), Math.min(wide, READABLE));
  const tall = Math.min(it.h, (stage.height - pad * 2) / z);
  const [, y, , hgt] = rectsOf(it.id)?.[c.id] || c.anchor?.rect || (c.anchor?.point ? [...c.anchor.point, 0, 0] : [0, 0, 0, 0]);
  const top = Math.max(0, Math.min(it.h - tall, y + Math.min(hgt, tall) / 2 - tall / 2));
  const v = viewRect(heading());
  const whole = tall >= it.h;
  const from = it.y + (whole ? 0 : y);
  const to = whole ? it.y + it.h : from + Math.min(hgt, tall);
  const seen = it.x >= v.x && it.x + it.w <= v.x + v.w && from >= v.y && to <= v.y + v.h;
  if (seen && heading().z >= z * 0.7) return;
  fit({ x: it.x, y: it.y + top, w: it.w, h: tall }, { max: 1, pad });
}
