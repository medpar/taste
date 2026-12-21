import { toast } from '../dom.js';
import { S, isFrame, item, setTool } from '../store.js';
import { toWorld } from './camera.js';
import * as frames from './frames.js';
import { toolDown } from './pointer.js';
import { keepLive, setHover, stageEl } from './stage.js';
import { insertAtPoint } from './structure.js';

/**
 * The Text tool (T) drops a line of text into a draft and starts typing; the
 * shapes are in shapes.js. With the Select tool, the element under the
 * pointer of the selected screen is outlined before it is clicked.
 */

const isDraft = (it) => it && (it.kind === 'html' || it.kind === 'jsx');

export function initDraw() {
  const stage = stageEl();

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
    if (S.tool !== 'select' || e.buttons || S.editing) return;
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
