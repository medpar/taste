import { h } from '../dom.js';

/**
 * The heights of the lists in the Design tab. Pages and Live app each scroll
 * in a part of their own, and “On this page” takes what is left. The line
 * under a part resizes it: drag it, or use the arrow keys when it has the
 * focus. Double-click puts the default back. Heights are kept for next time.
 */

const MIN = 28; // one row
const STEP = 28;
const REST = 200; // what “On this page” keeps by default, when it has that much to show
const REST_MIN = 56; // and when you set the heights
const ALL = 9999; // as tall as its list, also when the list grows

const key = (id) => `taste.side.height.${id}`;

function saved(id) {
  try {
    return Number(localStorage.getItem(key(id))) || 0;
  } catch {
    return 0;
  }
}

function remember(id, px) {
  try {
    if (px) localStorage.setItem(key(id), String(px));
    else localStorage.removeItem(key(id));
  } catch {}
}

const parts = () => [...document.querySelectorAll('#left .side-part')];
const partOf = (id) => parts().find((el) => el.dataset.part === id);

/** A height that was set gives way only after the ones that were not. */
function size(el, px) {
  el.style.maxHeight = px ? `${px}px` : '';
  el.style.flexShrink = px ? 1 : 1000;
}

/** A list that scrolls by itself. */
export function sidePart(id, ...kids) {
  const el = h('div.side-part', { 'data-part': id }, ...kids);
  size(el, saved(id));
  return el;
}

/** What “On this page” keeps for itself, once the panel is drawn. */
export function fitRest() {
  const rest = document.querySelector('#left .side-scroll');
  const all = parts();
  // With nothing below to make room for, the last list takes what there is.
  if (!rest) return void (all.length && size(all.at(-1), 0));
  const rows = rest.querySelectorAll('.row, .layer').length || 2;
  rest.style.minHeight = `${all.some((el) => saved(el.dataset.part)) ? REST_MIN : Math.min(REST, rows * 28)}px`;
}

let sizing = false;
/** Whether a line is being dragged: the panel is not drawn again under the pointer. */
export const isSizing = () => sizing;

/** Holds the other lists as they are, so that what one gives or takes goes to “On this page”. Returns what lets go of them. */
function hold(el) {
  const rest = document.querySelector('#left .side-scroll');
  if (!rest) return () => {};
  // Measured before anything changes, as each change moves the rest.
  const now = parts().map((x) => ({ x, px: x.offsetHeight, cut: x.scrollHeight > x.offsetHeight + 1 }));
  rest.style.minHeight = `${REST_MIN}px`;
  for (const { x, px } of now) (x.style.maxHeight = `${px}px`), (x.style.flexShrink = x === el ? 1 : 0);
  const others = now.filter(({ x }) => x !== el);
  return () => {
    // One that did not fit would grow into the room just made for “On this page”.
    for (const { x, px, cut } of others) {
      if (cut) remember(x.dataset.part, px);
      size(x, saved(x.dataset.part));
    }
  };
}

const full = (el) => el.offsetHeight >= el.scrollHeight - 1;

/** Keeps the height a list ended up with. */
function keep(el, grip) {
  const px = full(el) ? ALL : el.offsetHeight;
  remember(el.dataset.part, px);
  size(el, px);
  grip.setAttribute('aria-valuenow', String(el.offsetHeight));
}

/** The line between two sections. It resizes the list above it, `id`; without one it is only a line. */
export function sideRule(id, redraw) {
  if (!id) return h('div.side-rule');
  const label = id === 'live' ? 'Live app' : 'Pages';
  const grip = h('div.side-rule.side-sizer', {
    role: 'separator',
    'aria-orientation': 'horizontal',
    'aria-label': `Resize ${label}`,
    'aria-valuemin': String(MIN),
    title: 'Drag to resize. Double-click for the default height.',
    'data-sizes': id,
    tabIndex: 0,
  });
  grip.addEventListener('focus', () => grip.setAttribute('aria-valuenow', String(partOf(id)?.offsetHeight || 0)));

  grip.addEventListener('pointerdown', (e) => {
    const el = partOf(id);
    if (e.button !== 0 || !el) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const app = document.getElementById('app');
    const y0 = e.clientY;
    const h0 = el.offsetHeight;
    let y = y0;
    let raf = 0;
    let release = null;
    const place = () => {
      raf = 0;
      size(el, Math.max(MIN, h0 + y - y0));
    };
    const move = (ev) => {
      y = ev.clientY;
      // A click, or the first of two, sets nothing.
      if (!release) {
        if (Math.abs(y - y0) < 3) return;
        sizing = true;
        release = hold(el);
        app.classList.add('is-sizing', 'is-sizing-y');
      }
      raf ||= requestAnimationFrame(place);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      if (!release) return;
      cancelAnimationFrame(raf);
      place();
      keep(el, grip);
      release();
      sizing = false;
      app.classList.remove('is-sizing', 'is-sizing-y');
      redraw();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => (remember(id, 0), redraw()));
  grip.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();
    const el = partOf(id);
    if (!el) return;
    const release = hold(el);
    size(el, Math.max(MIN, el.offsetHeight + (e.key === 'ArrowDown' ? STEP : -STEP)));
    keep(el, grip);
    release();
  });
  return grip;
}
