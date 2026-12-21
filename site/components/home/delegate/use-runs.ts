'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { still } from '../motion';
import { AT_ONCE, JOBS, stepsOf } from './jobs';

/** 'idle' before it was asked, 'queued' behind the others, a step while it runs, then 'done'. */
export type Run = { state: 'idle' | 'queued' | 'done' } | { state: 'run'; step: number };

const all = (state: 'idle' | 'queued' | 'done') => JOBS.map(() => ({ state }) as Run);
/** Work never takes the same time twice, and screens finishing together would look staged. */
const PACE = [1050, 1250, 820, 1150, 980];

/** Runs the wall's requests, a few at a time. The server renders the finished wall. */
export function useRuns(root: React.RefObject<HTMLElement | null>) {
  const [runs, setRuns] = useState<Run[]>(() => all('done'));
  const [playing, setPlaying] = useState(false);
  const turn = useRef(0);

  const start = useCallback(async () => {
    const id = ++turn.current;
    if (still()) return setRuns(all('done'));
    const wait = (ms: number) => new Promise<boolean>((done) => setTimeout(() => done(turn.current === id), ms));
    const put = (i: number, run: Run) => setRuns((list) => list.map((was, at) => (at === i ? run : was)));
    setPlaying(true);
    setRuns(all('queued'));
    let next = 0;
    const lane = async (slot: number) => {
      if (!(await wait(400 + slot * 260))) return;
      while (next < JOBS.length) {
        const i = next++;
        for (let step = 0; step < stepsOf(JOBS[i]).length; step++) {
          put(i, { state: 'run', step });
          if (!(await wait(PACE[i] * (step ? 1 : 0.7)))) return;
        }
        put(i, { state: 'done' });
        if (!(await wait(420))) return;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, (_, slot) => lane(slot)));
    if (turn.current === id) setPlaying(false);
  }, []);

  // The first time the wall comes into view, the requests are handed out.
  useEffect(() => {
    if (still() || !root.current) return;
    setRuns(all('idle'));
    const eye = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      eye.disconnect();
      void start();
    }, { threshold: 0.25 });
    eye.observe(root.current);
    return () => {
      eye.disconnect();
      turn.current++;
    };
  }, [root, start]);

  return { runs, playing, start };
}
