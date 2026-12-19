import { h } from '../dom.js';
import { S, isFrame, item, items, select } from '../store.js';
import { commitBoxes, renameTo, setNoteText } from './actions.js';
import { bounds, cam, fit, viewRect } from './camera.js';
import { setElement } from './edit.js';
import * as frames from './frames.js';
import { place } from './items.js';
import { elOf, lod, paint, rectsOf, stageEl } from './stage.js';

/** Modes of the canvas (using a screen, renaming, editing a note) and the commands panels and keys call. */

let hintEl = null;

export function setHint(...content) {
  hintEl?.remove();
  hintEl = null;
  if (content.length) stageEl().append((hintEl = h('div.hint', {}, content)));
}

/** Lets the pointer into a screen: scroll it, hover it, click through its states. */
export function interact(id) {
  const it = item(id);
  if (!it || !isFrame(it)) return;
  S.interact = id;
  frames.send(id, { t: 'motion', on: true });
  select([id]);
  lod();
  paint();
  setHint('Previewing ', h('b', {}, it.title), ': scroll, hover and click as in a browser. ', h('button.hint-stop', { onclick: leaveInteract }, 'Stop'), h('kbd', {}, 'Esc'));
}

export function leaveInteract() {
  if (!S.interact) return false;
  frames.send(S.interact, { t: 'motion', on: false });
  S.interact = null;
  paint();
  setHint();
  stageEl().focus();
  return true;
}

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
  t.addEventListener('keydown', key);
  t.addEventListener(
    'blur',
    () => {
      t.removeEventListener('keydown', key);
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
  const list = S.sel.map(item).filter(Boolean);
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

/** Brings a comment's element into view, close enough to read. */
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

export function revealComment(c) {
  const it = item(c.item);
  if (!it) return;
  const r = rectsOf(it.id)?.[c.id] || c.anchor?.rect || (c.anchor?.point ? [...c.anchor.point, 0, 0] : null);
  if (!r) return reveal([it.id]);
  const [x, y, w, hgt] = r;
  const v = viewRect();
  const seen = it.x + x >= v.x && it.x + x + w <= v.x + v.w && it.y + y >= v.y && it.y + y + hgt <= v.y + v.h;
  if (seen && cam.z >= 0.45) return;
  const span = Math.max(w + 280, Math.min(it.w, 960));
  fit({ x: it.x + x + w / 2 - span / 2, y: it.y + y + hgt / 2 - span * 0.3, w: span, h: span * 0.6 }, { max: 1, pad: 32 });
}
