import { h } from '../dom.js';

/**
 * The edges of the two side panels: drag one, or use the arrow keys when it
 * has the focus, to make a panel wider, for long names and comments.
 * Double-click puts the default width back. Each width is kept for next time.
 */

const SIDES = {
  left: { label: 'Resize the pages panel', initial: 232, min: 180, max: 520 },
  right: { label: 'Resize the right panel', initial: 320, min: 260, max: 640 },
};
// The canvas always keeps this much room between the panels.
const CANVAS_MIN = 320;
const STEP = 16;

const key = (side) => `taste.side.width.${side}`;

function saved(side) {
  try {
    return Number(localStorage.getItem(key(side))) || 0;
  } catch {
    return 0;
  }
}

function remember(side, w) {
  try {
    if (w === SIDES[side].initial) localStorage.removeItem(key(side));
    else localStorage.setItem(key(side), String(w));
  } catch {}
}

export function initPanelResize(app = document.getElementById('app')) {
  // The width a panel has when it is shown; `--left` and `--right` are 0 while it is hidden.
  const width = (side) => parseFloat(app.style.getPropertyValue(`--${side}-w`)) || SIDES[side].initial;

  /** Sets a panel's width, within its limits and leaving the canvas its room. */
  function set(side, w, { keep = true } = {}) {
    const { min, max } = SIDES[side];
    const other = side === 'left' ? 'right' : 'left';
    const otherW = app.classList.contains(`no-${other}`) ? 0 : width(other);
    const room = app.clientWidth - otherW - CANVAS_MIN;
    const next = Math.round(Math.max(min, Math.min(max, room, w)));
    app.style.setProperty(`--${side}-w`, `${next}px`);
    grips[side].setAttribute('aria-valuenow', String(next));
    if (keep) remember(side, next);
  }

  const grips = {};
  for (const [side, s] of Object.entries(SIDES)) {
    const grip = h(`div.side-grip.side-grip-${side}`, {
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': s.label,
      'aria-valuemin': String(s.min),
      'aria-valuemax': String(s.max),
      title: 'Drag to resize. Double-click for the default width.',
      tabIndex: 0,
    });
    grips[side] = grip;
    // The left panel grows as its edge moves right; the right panel as its edge moves left.
    const dir = side === 'left' ? 1 : -1;

    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const x0 = e.clientX;
      const w0 = width(side);
      app.classList.add('is-sizing');
      let raf = 0;
      let x = x0;
      const move = (ev) => {
        x = ev.clientX;
        raf ||= requestAnimationFrame(() => {
          raf = 0;
          set(side, w0 + (x - x0) * dir, { keep: false });
        });
      };
      const up = () => {
        cancelAnimationFrame(raf);
        set(side, w0 + (x - x0) * dir);
        app.classList.remove('is-sizing');
        grip.removeEventListener('pointermove', move);
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
      grip.addEventListener('pointercancel', up, { once: true });
    });
    grip.addEventListener('dblclick', () => set(side, s.initial));
    grip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      e.stopPropagation();
      set(side, width(side) + (e.key === 'ArrowRight' ? STEP : -STEP) * dir);
    });
    app.append(grip);
  }

  for (const side of Object.keys(SIDES)) {
    const w = saved(side);
    if (w) set(side, w, { keep: false });
    else grips[side].setAttribute('aria-valuenow', String(SIDES[side].initial));
  }
  // A smaller window takes the room back from the panels before the canvas.
  addEventListener('resize', () => {
    for (const side of Object.keys(SIDES)) if (app.style.getPropertyValue(`--${side}-w`)) set(side, saved(side) || width(side), { keep: false });
  });
}
