'use client';

import { useSyncExternalStore } from 'react';

/**
 * Reduced motion is respected: every part of the page then shows its last frame. A reader who
 * wants to see it move can turn motion on here, for this site only.
 */
const KEY = 'taste-motion';
const QUERY = '(prefers-reduced-motion: reduce)';
const heard = new Set<() => void>();

const chosen = () => document.documentElement.dataset.motion === 'on';
export const still = () => typeof window !== 'undefined' && !chosen() && matchMedia(QUERY).matches;

export function setMotion(on: boolean) {
  if (on) document.documentElement.dataset.motion = 'on';
  else delete document.documentElement.dataset.motion;
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    // Private windows may refuse storage; the choice then lasts until the page closes.
  }
  heard.forEach((tell) => tell());
}

function listen(tell: () => void) {
  const query = matchMedia(QUERY);
  heard.add(tell);
  query.addEventListener('change', tell);
  return () => {
    heard.delete(tell);
    query.removeEventListener('change', tell);
  };
}

/** 'still': the device asks for less motion. 'chosen': it does, and the reader turned motion on. */
export function useMotion(): 'moving' | 'still' | 'chosen' {
  return useSyncExternalStore(listen, () => (still() ? 'still' : matchMedia(QUERY).matches ? 'chosen' : 'moving'), () => 'moving');
}
