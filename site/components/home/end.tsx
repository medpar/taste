'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { repoUrl } from '@/lib/shared';
import { createGradient } from './hero/gradient';
import { still } from './motion';
import { lerp, onFrame } from './ticker';

/** How much of the gradient is gone: nearly all of it, until someone reaches for the button. */
const REST = 0.74;
const NEAR = 0.42;

/** The last call, with the gradient waiting in the corner in case anyone wants it back. */
export function EndSection() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wanted = useRef(REST);

  useEffect(() => {
    const el = canvas.current!;
    let gradient: ReturnType<typeof createGradient> = null;
    let gone = 1;
    let stop: (() => void) | null = null;
    // What is left of it stays clear of the text: at the right on a wide sheet, at the top on a tall one.
    const from = (): [number, number] => [0, el.offsetHeight > el.offsetWidth ? 1 : 0];
    const tick = (now: number) => {
      gone = still() ? REST : lerp(gone, wanted.current, 0.06);
      gradient?.draw(now / 1000, gone, from());
      if (still()) halt();
    };
    const halt = () => {
      stop?.();
      stop = null;
    };
    const eye = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return halt();
      gradient ??= createGradient(el);
      stop ??= onFrame(tick);
    });
    const sizes = new ResizeObserver(() => {
      gradient?.resize();
      if (!stop) gradient?.draw(performance.now() / 1000, gone, from());
    });
    eye.observe(el);
    sizes.observe(el);
    return () => {
      halt();
      eye.disconnect();
      sizes.disconnect();
    };
  }, []);

  const reach = (on: boolean) => () => {
    wanted.current = on ? NEAR : REST;
  };
  const restore = () => {
    scrollTo({ top: 0, behavior: 'instant' });
    dispatchEvent(new Event('taste:replay'));
  };

  return (
    <section className="part end">
      <div className="end-sheet">
        <canvas ref={canvas} aria-hidden="true" />
        <h2>Now comment on your own screens</h2>
        <div className="end-actions" data-no-pick>
          <a className="btn btn-main" href={repoUrl}>Source on GitHub</a>
          <Link className="btn" href="/docs/quickstart">Get started</Link>
        </div>
        <p data-no-pick>
          The purple gradient is still in this page&apos;s history.{' '}
          <button type="button" onClick={restore} onPointerEnter={reach(true)} onPointerLeave={reach(false)} onFocus={reach(true)} onBlur={reach(false)}>Put it back</button>
        </p>
      </div>
      <footer>
        <span>Taste</span>
        <nav aria-label="Footer">
          <Link href="/docs">Docs</Link>
          <Link href="/docs/format">File format</Link>
          <a href={repoUrl}>GitHub</a>
        </nav>
      </footer>
    </section>
  );
}
