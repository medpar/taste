'use client';

import { useLayoutEffect, useRef } from 'react';
import { COMMENTS } from './comments';
import type { Now } from './use-review';

/** Where the comment on the background is pinned, as a share of the sheet. The gradient leaves from here. */
export const FIRST_PIN: [number, number] = [0.86, 0.17];

/** An element's box inside the board, without transforms, so it holds while the camera moves. */
function boxIn(el: HTMLElement, board: HTMLElement) {
  let [x, y] = [0, 0];
  for (let at: HTMLElement | null = el; at && at !== board; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** What sits on top of the hero while it is reviewed: the pin, its comment, the halo and the agent's cursor. */
export function Marks({ now, step }: { now: Now | null; step: number }) {
  const root = useRef<HTMLDivElement>(null);
  const halo = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const i = now?.i ?? -1;
  const fixed = i >= 0 && step > i;

  useLayoutEffect(() => {
    const board = root.current?.parentElement;
    if (!board || i < 0) return;
    const sheet = board.querySelector<HTMLElement>('.sheet')!;
    const before = i === 0 ? sheet : sheet.querySelector<HTMLElement>(`[data-slop="${i}"]`)!;
    const after = fixed ? sheet.querySelector<HTMLElement>(`[data-real="${i}"]`) : null;
    const target = boxIn(after ?? before, board);
    const pad = i === 0 ? 0 : 8;
    const page = boxIn(sheet, board);
    // A halo stays inside the sheet, like the elements it goes around.
    const left = Math.max(page.x, target.x - pad);
    const top = Math.max(page.y, target.y - pad);
    const right = Math.min(page.x + page.w, target.x + target.w + pad);
    const bottom = Math.min(page.y + page.h, target.y + target.h + pad);
    Object.assign(halo.current!.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    if (!fixed) {
      const from = boxIn(before, board);
      const x = i === 0 ? page.x + page.w * FIRST_PIN[0] : Math.min(from.x + from.w + 4, page.x + page.w - 24);
      const y = i === 0 ? page.y + page.h * FIRST_PIN[1] : from.y - 6;
      pin.current!.style.transform = `translate(${x}px, ${y}px)`;
      pin.current!.dataset.side = x > page.x + page.w - 250 ? 'left' : 'right';
    }
    cursor.current!.style.transform = `translate(${i === 0 ? page.x + page.w * 0.82 : left + (right - left) * 0.62}px, ${i === 0 ? page.y + page.h * 0.26 : Math.min(bottom - 14, page.y + page.h - 40)}px)`;
  }, [i, fixed]);

  const gone = i === 1 && fixed;
  return (
    <div className="marks" ref={root} aria-hidden="true">
      <div className="halo" ref={halo} data-on={!!now && now.phase === 'work' && !gone} />
      <div className="mark-pin" ref={pin} data-on={!!now}>
        <span className="pin" data-state={fixed ? 'done' : 'open'} key={i}>{i + 1}</span>
        <span className="bubble" key={`say-${i}`}>{COMMENTS[i]?.say}</span>
      </div>
      <div className="agent" ref={cursor} data-on={!!now}>
        <svg width="18" height="18" viewBox="0 0 24 24"><path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z" /></svg>
        <span>Agent</span>
      </div>
    </div>
  );
}
