import { flushSync } from 'react-dom';
import { still } from '../motion';

const MOVE = 'cubic-bezier(.3, 1.18, .38, 1)';
const running = new WeakMap<Element, Animation>();

/**
 * Changes the screen and moves every part marked `data-move` from where it was to where it is now.
 * Parts keep their own element between the table and the harbour, so a name travels to its boat.
 */
export function rearrange(root: HTMLElement, change: () => void) {
  if (still()) return flushSync(change);
  const parts = [...root.querySelectorAll<HTMLElement>('[data-move]')];
  const boxes = () => parts.map((part) => (part.offsetParent ? part.getBoundingClientRect() : null));
  const before = boxes();
  for (const part of parts) running.get(part)?.cancel();
  flushSync(change);
  const after = boxes();
  parts.forEach((part, i) => {
    const [was, now] = [before[i], after[i]];
    if (!now) return;
    let from: Keyframe;
    if (was) {
      const size = part.dataset.move === 'size' ? was.height / now.height : 1;
      const [x, y] = [was.left - now.left, was.top - now.top];
      if (Math.abs(x) + Math.abs(y) < 0.5 && Math.abs(size - 1) < 0.01) return;
      from = { transform: `translate(${x}px, ${y}px) scale(${size})`, transformOrigin: '0 0' };
    } else from = { opacity: 0, transform: 'scale(.6)' };
    const to: Keyframe = { opacity: 1, transform: 'none', ...(was && { transformOrigin: '0 0' }) };
    running.set(part, part.animate([from, to], { duration: was ? 640 : 460, delay: was ? 0 : 140 + (i % 7) * 26, easing: MOVE, fill: 'backwards' }));
  });
}

/** Changes the screen inside a circle that opens from a point. What it was stays underneath until it is covered. */
export function uncover(root: HTMLElement, at: DOMRect, change: () => void) {
  if (still()) return flushSync(change);
  const box = root.getBoundingClientRect();
  const under = root.cloneNode(true) as HTMLElement;
  under.classList.add('live-under');
  under.setAttribute('aria-hidden', 'true');
  root.before(under);
  flushSync(change);
  const [x, y] = [at.left + at.width / 2 - box.left, at.top + at.height / 2 - box.top];
  const far = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));
  const open = root.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }], { duration: 760, easing: 'cubic-bezier(.5, 0, .2, 1)' });
  open.finished.catch(() => {}).finally(() => under.remove());
}
