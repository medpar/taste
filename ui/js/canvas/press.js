import { h, toast } from '../dom.js';
import { canEdit } from '../cloud.js';
import { S, isLocked, item, select, setPanel } from '../store.js';
import { cam, toWorld } from './camera.js';
import { LOCKED, asElement, pickAfterReload, pickAllAfterReload, setElements, write, writeMany } from './edit.js';
import * as frames from './frames.js';
import { keepLive, markOne } from './stage.js';

/**
 * A press inside a screen, as design tools take it: a click picks the element
 * under the pointer (the outermost one that is not a page wrapper, or one at
 * the depth you are working at; ⌘ for the innermost), Shift adds it to the
 * picked ones or takes it away, and a drag moves them: within the flow, to
 * another place among their siblings or into another container; when they
 * are absolute, to a new left and top. The screen itself moves by its name.
 */

const isDraft = (it) => it && (it.kind === 'html' || it.kind === 'jsx');

/** What is drawn while elements are dragged: where they would go. Read by renderMarks. */
export const dragMark = { item: null, line: null, ghosts: null };

const local = (it, e) => {
  const p = toWorld(e.clientX, e.clientY);
  return { x: p.x - it.x, y: p.y - it.y };
};

/** Which element a click at this point picks. Resolves `{r}` (a frame's description), `{locked}` or null when the screen cannot answer. */
export async function pickUnder(it, e, mode) {
  if (!frames.isReady(it.id)) return null;
  const p = local(it, e);
  const here = S.element?.item === it.id ? S.element : null;
  const m = mode || (e.metaKey || e.ctrlKey ? 'deep' : here ? 'near' : 'top');
  const r = await frames.pickAt(it.id, p.x, p.y, m, here?.i);
  if (!r) return null;
  if (r.locked) return { locked: true };
  return r.anchor ? { r } : { none: true };
}

/**
 * A press inside a screen with the Select tool. The frame answers which
 * element is under the pointer a moment later, so the pointer is followed
 * from the start and what it did meanwhile is played back.
 */
export async function pressScreen(e, it, track) {
  keepLive(it.id);
  const g = { last: null, up: null, move: null, onUp: null };
  track(e, {
    move: (ev) => (g.move ? g.move(ev) : (g.last = ev)),
    up: (ev) => (g.onUp ? g.onUp(ev) : (g.up = ev)),
  });
  const got = await pickUnder(it, e);
  if (!got || got.locked || got.none) {
    // A locked element is passed over, and so is a screen that cannot answer: the press picks the screen.
    if (!e.shiftKey) select([it.id]);
    return;
  }
  const el = asElement(it.id, got.r);
  const same = S.element?.item === it.id ? S.elements : [];
  const has = same.findIndex((x) => x.i === el.i);
  setPanel('inspect');
  if (e.shiftKey) {
    // Shift adds an element of the same screen, or takes a picked one away.
    setElements(it.id, has >= 0 ? same.filter((_, k) => k !== has) : [...same, el]);
    return;
  }
  if (has < 0) setElements(it.id, [el]);
  else if (same.length > 1) setElements(it.id, [...same.filter((_, k) => k !== has), same[has]]);
  dragElements(e, it, g);
}

/** Follows a press on picked elements: a drag moves them, a click leaves them picked. */
function dragElements(e, it, g) {
  const list = [...S.elements];
  const start = { x: e.clientX, y: e.clientY };
  let moving = false;
  let blocked = false;
  let target = null;
  let asking = false;
  let latest = null;
  const abs = list.every((x) => x.node?.abs);
  const from = list.map((x) => ({ left: parseFloat(x.styles?.left) || 0, top: parseFloat(x.styles?.top) || 0 }));

  const begin = () => {
    if (!canEdit()) return (blocked = true);
    if (!isDraft(it)) return (blocked = true), toast('Fork this live screen to change it here.');
    if (isLocked(it)) return (blocked = true), toast(LOCKED, { error: true });
    if (list.some((x) => x.node?.root && !x.node.prev && !x.node.next && !x.node.abs)) return (blocked = true);
    moving = true;
    S.busy = true;
    document.documentElement.classList.add('is-moving-el');
  };

  const delta = (ev) => {
    let dx = (ev.clientX - start.x) / cam.z;
    let dy = (ev.clientY - start.y) / cam.z;
    // Shift keeps the move straight across or straight down.
    if (ev.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
    return { dx: Math.round(dx), dy: Math.round(dy) };
  };

  const ask = () => {
    if (asking || !latest) return;
    const ev = latest;
    latest = null;
    asking = true;
    const p = local(it, ev);
    frames.dropAt(it.id, p.x, p.y, list.map((x) => x.i)).then((r) => {
      asking = false;
      if (!moving) return;
      target = r?.drop || null;
      dragMark.line = target?.line || null;
      markOne(it.id);
      if (latest) ask();
    });
  };

  const handlers = {
    move(ev) {
      if (blocked) return;
      if (!moving && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return;
      if (!moving && (begin(), blocked)) return;
      const { dx, dy } = delta(ev);
      dragMark.item = it.id;
      if (abs) {
        // Absolute elements follow the pointer in the screen itself, and are written once on release.
        list.forEach((x, k) => frames.send(it.id, { t: 'style', i: x.i, style: { left: `${from[k].left + dx}px`, top: `${from[k].top + dy}px` } }));
        dragMark.ghosts = null;
      } else {
        dragMark.ghosts = list.map((x) => [x.rect[0] + dx, x.rect[1] + dy, x.rect[2], x.rect[3]]);
        latest = ev;
        ask();
      }
      markOne(it.id);
    },
    async up(ev) {
      document.documentElement.classList.remove('is-moving-el');
      const was = moving;
      moving = false;
      S.busy = false;
      Object.assign(dragMark, { item: null, line: null, ghosts: null });
      markOne(it.id);
      if (!was) return;
      if (abs) {
        const { dx, dy } = delta(ev);
        if (!dx && !dy) return;
        if (ev.altKey) {
          // ⌥: the originals go back to where they were, and copies stay here.
          list.forEach((x, k) => frames.send(it.id, { t: 'style', i: x.i, style: { left: x.styles?.left || '', top: x.styles?.top || '' } }));
          const copies = list.filter((x) => x.node?.src?.at != null).map((x) => ({ at: x.node.src.at, tag: x.anchor.tag, style: { left: `${from[list.indexOf(x)].left + dx}px`, top: `${from[list.indexOf(x)].top + dy}px` } }));
          const r = await write(it, list.at(-1).node, { op: 'duplicate', from: copies }, 'copy');
          if (r) pickAllAfterReload(it.id, r.ats);
          return;
        }
        const edits = list.map((x, k) => ({ node: x.node, edit: { style: { left: `${from[k].left + dx}px`, top: `${from[k].top + dy}px` } } }));
        return writeMany(it, edits, list.length > 1 ? `move of ${list.length} elements` : 'move');
      }
      if (!target) return;
      const moved = list.map((x) => x.node?.src).filter((s) => s?.at != null);
      if (moved.length !== list.length) return toast('These elements are not written in the screen file.');
      const fromRefs = list.map((x) => ({ at: x.node.src.at, tag: x.anchor.tag }));
      const copy = ev.altKey;
      if (!copy && fromRefs.length === 1 && fromRefs[0].at === target.at) return;
      const r = await write(it, list[list.length - 1].node, { op: 'move', from: fromRefs, to: { at: target.at, tag: target.tag }, where: target.where, copy }, copy ? 'copy' : list.length > 1 ? `move of ${list.length} elements` : 'move');
      if (r?.at != null) pickAfterReload(it.id, r.at);
    },
  };
  g.move = handlers.move;
  g.onUp = handlers.up;
  if (g.last) handlers.move(g.last);
  if (g.up) handlers.up(g.up);
}

/** Marks drawn while dragging: the ghost of each dragged element and the line where they would land. */
export function dragMarks(it) {
  if (dragMark.item !== it.id) return [];
  const out = [];
  for (const g of dragMark.ghosts || []) out.push(h('div.outline.is-ghost', { style: { left: `${g[0]}px`, top: `${g[1]}px`, width: `${g[2]}px`, height: `${g[3]}px` } }));
  const l = dragMark.line;
  if (l) out.push(h(`div.drop-line.${l[2] ? 'is-h' : 'is-v'}`, { style: { left: `${l[0]}px`, top: `${l[1]}px`, width: `${l[2]}px`, height: `${l[3]}px` } }));
  return out;
}
