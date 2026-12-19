import { h, toast } from '../dom.js';
import { S, isFrame, item, setTool } from '../store.js';
import { cam, toWorld } from './camera.js';
import * as frames from './frames.js';
import { toolDown } from './pointer.js';
import { keepLive, setHover, stageEl } from './stage.js';
import { insertAtPoint } from './structure.js';

/**
 * Drawing into a draft screen: the Rectangle tool (R) drags out a box, the
 * Text tool (T) drops a line of text and starts typing. Both become plain
 * elements in the screen file, inside the element under the pointer. With
 * the Select tool, the element under the pointer of the selected screen is
 * outlined before it is clicked.
 */

const isDraft = (it) => it && (it.kind === 'html' || it.kind === 'jsx');
const RECT_FILL = '#d9d9d9';

export function initDraw() {
  const stage = stageEl();

  toolDown.rect = (e, it) => {
    if (!isDraft(it)) return toast('Draw inside a draft screen.');
    const a = toWorld(e.clientX, e.clientY);
    const r0 = stage.getBoundingClientRect();
    let box = null;
    stage.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const b = toWorld(ev.clientX, ev.clientY);
      if (!box && Math.hypot(b.x - a.x, b.y - a.y) * cam.z < 4) return;
      if (!box) stage.append((box = h('div.marquee.is-frame.is-rect')));
      Object.assign(box.style, { left: `${Math.min(e.clientX, ev.clientX) - r0.left}px`, top: `${Math.min(e.clientY, ev.clientY) - r0.top}px`, width: `${Math.abs(ev.clientX - e.clientX)}px`, height: `${Math.abs(ev.clientY - e.clientY)}px` });
      box.dataset.size = `${Math.round(Math.abs(b.x - a.x))} × ${Math.round(Math.abs(b.y - a.y))}`;
    };
    const stop = () => {
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', cancel);
    };
    const cancel = () => (stop(), box?.remove());
    const up = (ev) => {
      stop();
      const b = toWorld(ev.clientX, ev.clientY);
      const w = box ? Math.max(4, Math.round(Math.abs(b.x - a.x))) : 100;
      const hgt = box ? Math.max(4, Math.round(Math.abs(b.y - a.y))) : 100;
      box?.remove();
      setTool('select');
      const html = `<div data-layer="Rectangle" style="width: ${w}px; height: ${hgt}px; background: ${RECT_FILL}"></div>`;
      insertAtPoint(it, Math.min(a.x, b.x) - it.x, Math.min(a.y, b.y) - it.y, html, { label: 'rectangle' });
    };
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', cancel);
  };

  toolDown.text = (e, it) => {
    if (!isDraft(it)) return toast('Click inside a draft screen to add text.');
    const p = toWorld(e.clientX, e.clientY);
    setTool('select');
    insertAtPoint(it, p.x - it.x, p.y - it.y, '<p data-layer="Text">Text</p>', { label: 'text', edit: true });
  };

  // Hover outline inside the selected screen, so a click picks what it promises.
  let turn = 0;
  let busy = false;
  let last = null;
  const peek = () => {
    if (!last) return;
    const { it, x, y } = last;
    last = null;
    busy = true;
    const t = ++turn;
    frames.hit(it.id, x, y).then((r) => {
      busy = false;
      if (t === turn && S.tool === 'select') setHover(r && !(S.element?.item === it.id && S.element.i === r.i) ? { item: it.id, rect: r.rect, peek: true, name: r.node?.name } : null);
      if (last) peek();
    });
  };
  // A click picks; the outline it promised gives way to the picked one.
  stage.addEventListener('pointerdown', () => {
    if (!turn) return;
    turn++;
    last = null;
    setHover(null);
  });
  stage.addEventListener('pointermove', (e) => {
    if (S.tool !== 'select' || e.buttons || S.interact || S.editing) return;
    const el = e.target.closest?.('.item');
    const it = el ? item(el.dataset.id) : null;
    if (!it || !isFrame(it) || !S.sel.includes(it.id) || S.sel.length !== 1) {
      if (turn) {
        turn++;
        setHover(null);
      }
      return;
    }
    keepLive(it.id);
    const p = toWorld(e.clientX, e.clientY);
    last = { it, x: p.x - it.x, y: p.y - it.y };
    if (!busy) peek();
  });
}
