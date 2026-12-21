'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { still } from '../motion';
import { BEAT, COMMENTS } from './comments';

export type Phase = 'open' | 'work' | 'done';
export interface Now { i: number; phase: Phase }

const ALL = COMMENTS.length;

/**
 * The review as a small player. `step` is how many comments are fixed, `seen` how many have
 * landed, `now` the one being worked on. The server renders the end of it: a finished page.
 */
export function useReview() {
  const [step, setStep] = useState(ALL);
  const [seen, setSeen] = useState(ALL);
  const [now, setNow] = useState<Now | null>(null);
  const [playing, setPlaying] = useState(false);
  const run = useRef(0);

  /** Plays comments `from` up to `to`. A newer call, a skip or an unmount ends it. */
  const play = useCallback(async (from: number, to: number, lead = 420) => {
    const id = ++run.current;
    const wait = (ms: number) => new Promise<boolean>((done) => setTimeout(() => done(run.current === id), ms));
    if (still()) {
      setStep(to);
      setSeen(ALL);
      setNow({ i: to - 1, phase: 'done' });
      return;
    }
    setPlaying(true);
    setNow(null);
    setStep(from);
    if (!(await wait(lead))) return;
    for (let i = from; i < to; i++) {
      setSeen((n) => Math.max(n, i + 1));
      setNow({ i, phase: 'open' });
      if (!(await wait(BEAT.open))) return;
      setNow({ i, phase: 'work' });
      if (!(await wait(BEAT.reach))) return;
      setStep(i + 1);
      if (!(await wait(BEAT.edit))) return;
      setNow({ i, phase: 'done' });
      if (!(await wait(BEAT.rest))) return;
    }
    await wait(700);
    if (run.current !== id) return;
    setNow(null);
    setPlaying(false);
  }, []);

  /** The whole review again, from the page as it was generated. */
  const replay = useCallback(() => {
    if (!still()) setSeen(0);
    void play(0, ALL, 1100);
  }, [play]);

  const finish = useCallback(() => {
    run.current++;
    setPlaying(false);
    setNow(null);
    setSeen(ALL);
    setStep(ALL);
  }, []);

  /** Back to one comment, to watch only that one land. */
  const show = useCallback((i: number) => {
    setSeen(ALL);
    void play(i, i + 1);
  }, [play]);

  // Before the first paint after hydration: open on the generated page, unless the reader is
  // already further down or asked for less motion.
  useLayoutEffect(() => {
    if (still() || window.scrollY > 80 || location.hash) return;
    setStep(0);
    setSeen(0);
    void play(0, ALL, 1500);
    return () => {
      run.current++;
    };
  }, [play]);

  // The inline script in the page held the generated look until now.
  useEffect(() => {
    const id = requestAnimationFrame(() => delete document.documentElement.dataset.hero);
    return () => cancelAnimationFrame(id);
  }, []);

  return { step, seen, now, playing, replay, finish, show, resume: () => void play(step, ALL) };
}

export type Review = ReturnType<typeof useReview>;
