import { h, toast } from '../dom.js';
import { setTool } from '../store.js';
import { cam, fit, stageBox, toWorld, zoomAt } from './camera.js';
import { toolDown, track } from './pointer.js';
import { stageEl } from './stage.js';
import { insertAtPoint } from './structure.js';

/**
 * The shape tools: Rectangle (R), Ellipse (O) and Line (L) draw plain
 * elements into a draft. ⇧ keeps a shape square, and a line straight or at
 * 45°. The Zoom tool (Z) is here too: a click zooms in on a point, ⌥-click
 * out, and a drag fills the canvas with an area.
 */

const isDraft = (it) => it && (it.kind === 'html' || it.kind === 'jsx');
const FILL = '#d9d9d9';
const INK = '#1a1a1a';

/** Follows a drag that draws a box. `done({x, y, w, h}, moved)` gets it in canvas units. */
function drag(e, cls, done, { square = true } = {}) {
  const a = toWorld(e.clientX, e.clientY);
  const r0 = stageBox();
  let box = null;
  const to = (ev) => {
    const b = toWorld(ev.clientX, ev.clientY);
    let [dx, dy] = [b.x - a.x, b.y - a.y];
    if (square && ev.shiftKey) {
      const n = Math.max(Math.abs(dx), Math.abs(dy));
      dx = n * Math.sign(dx || 1);
      dy = n * Math.sign(dy || 1);
    }
    return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
  };
  track(e, {
    move(ev) {
      if (!box && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      if (!box) stageEl().append((box = h(`div.marquee.is-frame${cls}`)));
      const r = to(ev);
      box.style.transform = `translate3d(${cam.x + r.x * cam.z}px, ${cam.y + r.y * cam.z}px, 0)`;
      box.style.width = `${r.w * cam.z}px`;
      box.style.height = `${r.h * cam.z}px`;
      box.dataset.size = `${Math.round(r.w)} × ${Math.round(r.h)}`;
    },
    up(ev) {
      box?.remove();
      done(to(ev), !!box, r0);
    },
  });
}

function shape(name, radius) {
  return (e, it) => {
    if (!isDraft(it)) return toast('Draw inside a draft screen.');
    drag(e, radius ? '.is-rect.is-round' : '.is-rect', (r, moved) => {
      setTool('select');
      const [w, hgt] = moved ? [Math.max(4, Math.round(r.w)), Math.max(4, Math.round(r.h))] : [100, 100];
      const html = `<div data-layer="${name}" style="width: ${w}px; height: ${hgt}px;${radius ? ` border-radius: ${radius};` : ''} background: ${FILL}"></div>`;
      insertAtPoint(it, r.x - it.x, r.y - it.y, html, { label: name.toLowerCase() });
    });
  };
}

function line(e, it) {
  if (!isDraft(it)) return toast('Draw inside a draft screen.');
  const a = toWorld(e.clientX, e.clientY);
  let mark = null;
  const to = (ev) => {
    const b = toWorld(ev.clientX, ev.clientY);
    let angle = Math.atan2(b.y - a.y, b.x - a.x);
    const step = Math.PI / 4;
    if (ev.shiftKey) angle = Math.round(angle / step) * step;
    return { n: Math.hypot(b.x - a.x, b.y - a.y), angle };
  };
  track(e, {
    move(ev) {
      const { n, angle } = to(ev);
      if (!mark && n * cam.z < 4) return;
      if (!mark) stageEl().append((mark = h('div.draw-line')));
      mark.style.transform = `translate(${cam.x + a.x * cam.z}px, ${cam.y + a.y * cam.z}px) rotate(${angle}rad)`;
      mark.style.width = `${n * cam.z}px`;
    },
    up(ev) {
      mark?.remove();
      setTool('select');
      const { n, angle } = mark ? to(ev) : { n: 160, angle: 0 };
      const deg = Math.round((angle * 180) / Math.PI);
      const html = `<div data-layer="Line" style="width: ${Math.max(4, Math.round(n))}px; height: 2px; background: ${INK}${deg ? `; transform: rotate(${deg}deg); transform-origin: 0 50%` : ''}"></div>`;
      insertAtPoint(it, a.x - it.x, a.y - it.y, html, { label: 'line' });
    },
  });
}

export function initShapes() {
  toolDown.rect = shape('Rectangle');
  toolDown.ellipse = shape('Ellipse', '50%');
  toolDown.line = line;
  toolDown.zoom = (e) =>
    drag(
      e,
      '',
      (r, moved) => {
        setTool('select');
        if (moved) fit(r, { max: 8, pad: 0 });
        else zoomAt(e.clientX, e.clientY, e.altKey ? 0.5 : 2);
      },
      { square: false },
    );
}
