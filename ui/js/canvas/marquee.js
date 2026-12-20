import { h } from '../dom.js';
import { S, isFrame, items, select, setPanel } from '../store.js';
import { stageBox, toWorld } from './camera.js';
import { asElement, setElement, setElements } from './edit.js';
import * as frames from './frames.js';
import { track } from './pointer.js';
import { pickUnder } from './press.js';
import { keepLive, stageEl } from './stage.js';

/**
 * A box drawn by dragging. From the empty canvas it selects the screens it
 * holds whole; when it only reaches into one screen, it selects the elements
 * of that screen it touches, as Paper does. ⌘-drag on a screen draws the box
 * inside it; ⌘-click there picks the innermost element under the pointer.
 */
export function marquee(e, inside = null) {
  const stage = stageEl();
  const r0 = stageBox();
  const a = { x: e.clientX, y: e.clientY };
  const start = toWorld(a.x, a.y);
  const keep = e.shiftKey ? S.sel : [];
  const keepEls = e.shiftKey && S.element ? S.elements : [];
  let box = null;
  let latest = null;
  let raf = 0;
  let lastKey = S.sel.join();
  let asking = false;
  let queued = null;
  if (inside) keepLive(inside.id);

  const rectOf = (ev) => {
    const p = toWorld(ev.clientX, ev.clientY);
    return { x0: Math.min(start.x, p.x), x1: Math.max(start.x, p.x), y0: Math.min(start.y, p.y), y1: Math.max(start.y, p.y) };
  };

  // Elements of one screen under the box, at the depth of what is picked there, else at the page's own level.
  const elementsIn = (it, r) => {
    queued = { it, r };
    if (asking) return;
    asking = true;
    const { it: one, r: rr } = queued;
    queued = null;
    const here = S.element?.item === one.id && keepEls.length ? keepEls[0] : null;
    frames.within(one.id, [rr.x0 - one.x, rr.y0 - one.y, rr.x1 - rr.x0, rr.y1 - rr.y0], here?.i).then((res) => {
      asking = false;
      if (!box) return;
      const found = (res?.many || []).filter(Boolean).map((d) => asElement(one.id, d));
      const all = [...keepEls.filter((k) => !found.some((f) => f.i === k.i)), ...found];
      if (all.length) setElements(one.id, all);
      else select([one.id]);
      if (queued) elementsIn(queued.it, queued.r);
    });
  };

  const paint = () => {
    raf = 0;
    const ev = latest;
    if (!ev) return;
    if (!box && Math.hypot(ev.clientX - a.x, ev.clientY - a.y) < 4) return;
    if (!box) stage.append((box = h('div.marquee')));
    box.style.transform = `translate3d(${Math.min(a.x, ev.clientX) - r0.left}px, ${Math.min(a.y, ev.clientY) - r0.top}px, 0)`;
    box.style.width = `${Math.abs(ev.clientX - a.x)}px`;
    box.style.height = `${Math.abs(ev.clientY - a.y)}px`;
    const r = rectOf(ev);
    if (inside) return frames.isReady(inside.id) && elementsIn(inside, r);
    const touched = items().filter((it) => it.x < r.x1 && it.x + it.w > r.x0 && it.y < r.y1 && it.y + it.h > r.y0);
    const whole = touched.filter((it) => it.x >= r.x0 && it.x + it.w <= r.x1 && it.y >= r.y0 && it.y + it.h <= r.y1);
    // Reaching into one screen without holding it whole: its elements.
    if (!keep.length && !whole.length && touched.length === 1 && isFrame(touched[0]) && frames.isReady(touched[0].id)) return elementsIn(touched[0], r);
    const next = [...new Set([...keep, ...(whole.length ? whole : touched).map((it) => it.id)])];
    const key = next.join();
    if (key !== lastKey) {
      lastKey = key;
      select(next);
    }
  };

  track(e, {
    move(ev) {
      latest = ev;
      if (!raf) raf = requestAnimationFrame(paint);
    },
    async up(ev) {
      if (raf) {
        cancelAnimationFrame(raf);
        latest = ev;
        paint();
      }
      if (box) {
        box.remove();
        box = null;
        if (S.element) setPanel('inspect');
        return;
      }
      // A ⌘-click on a screen: the innermost element under the pointer.
      if (inside) {
        const g = await pickUnder(inside, ev, 'deep');
        if (g?.r) {
          const el = asElement(inside.id, g.r);
          if (e.shiftKey && S.element?.item === inside.id) setElements(inside.id, [...S.elements.filter((x) => x.i !== el.i), el]);
          else setElement(inside.id, g.r);
          setPanel('inspect');
        } else select([inside.id]);
        return;
      }
      if (S.sel.length || S.comment || S.element) select(keep);
    },
  });
}
