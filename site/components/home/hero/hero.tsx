'use client';

import { useEffect, useRef } from 'react';
import { Board } from '../board';
import { clamp, onFrame, smooth } from '../ticker';
import { useCamera } from './camera';
import { Layers, Toolbar } from './chrome';
import { createGradient } from './gradient';
import { FIRST_PIN, Marks } from './marks';
import { Neighbours } from './neighbours';
import { Rail } from './rail';
import { Real } from './real';
import { Slop } from './slop';
import { useReview } from './use-review';

/** How long the gradient takes to go, in ms: watched on its own, or on the way to the end. */
const LEAVE = 950;
const SKIP = 260;

/** Draws the gradient while there is any of it on screen, then lets the loop go. */
function useGradient(canvas: React.RefObject<HTMLCanvasElement | null>, on: boolean, watched: boolean) {
  const wanted = useRef(on);
  const time = useRef(LEAVE);
  const wake = useRef<() => void>(() => {});
  useEffect(() => {
    wanted.current = on;
    time.current = watched ? LEAVE : SKIP;
    wake.current();
  }, [on, watched]);
  useEffect(() => {
    const el = canvas.current!;
    let gradient: ReturnType<typeof createGradient> = null;
    let gone = 1;
    let last = 0;
    let seen = true;
    let stop: (() => void) | null = null;

    const tick = (now: number) => {
      const passed = Math.min(50, now - (last || now));
      last = now;
      gone = clamp(gone + (wanted.current ? -1 : 1) * (passed / time.current));
      gradient?.draw(now / 1000, smooth(gone), FIRST_PIN);
      el.style.opacity = gone < 1 ? '1' : '0';
      if ((gone === 1 && !wanted.current) || !seen) halt();
    };
    const halt = () => {
      stop?.();
      stop = null;
      last = 0;
    };
    wake.current = () => {
      if (stop || !seen || (!wanted.current && gone === 1)) return;
      if (!gradient) {
        gradient = createGradient(el);
        if (gradient) el.dataset.live = '';
        gone = wanted.current ? 0 : 1;
      }
      stop = onFrame(tick);
    };
    const eye = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen) wake.current();
    });
    const sizes = new ResizeObserver(() => gradient?.resize());
    eye.observe(el);
    sizes.observe(el);
    wake.current();
    return () => {
      halt();
      eye.disconnect();
      sizes.disconnect();
      wake.current = () => {};
    };
  }, [canvas]);
}

export function Hero() {
  const review = useReview();
  const track = useRef<HTMLElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const layers = useRef<HTMLDivElement>(null);
  const zoom = useRef<HTMLSpanElement>(null);
  const picked = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { step, now, playing, finish, replay } = review;

  useGradient(canvas, step === 0, step === 1);
  useCamera(() => {
    const board = world.current?.querySelector<HTMLElement>('.board-main');
    if (!track.current || !world.current || !board) return null;
    return {
      track: track.current, stage: track.current.firstElementChild as HTMLElement, world: world.current, board,
      rail: rail.current!, tools: tools.current!, layers: layers.current!, zoom: zoom.current!, picked: picked.current!,
    };
  });

  // "Put the gradient back" at the end of the page plays the review again.
  useEffect(() => {
    addEventListener('taste:replay', replay);
    return () => removeEventListener('taste:replay', replay);
  }, [replay]);

  return (
    <section className="track" ref={track} data-no-pick>
      <div className="stage">
        <div className="world" ref={world}>
          <Neighbours />
          <Board className="board-main" name="Home" over={<Marks now={now} step={step} />} onFocus={playing ? finish : undefined}>
            <div className="gradient-still" data-on={step === 0} />
            <canvas className="gradient" ref={canvas} aria-hidden="true" />
            <Slop step={step} />
            <Real step={step} />
          </Board>
        </div>
        <div className="picked" ref={picked} aria-hidden="true"><i /><i /><i /><i /></div>
        <Toolbar ref={tools} zoom={zoom} />
        <Layers ref={layers} />
        <Rail review={review} ref={rail} />
      </div>
    </section>
  );
}
