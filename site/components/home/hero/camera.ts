'use client';

import { useEffect } from 'react';
import { still } from '../motion';
import { clamp, lerp, onFrame, smooth } from '../ticker';

interface Parts {
  track: HTMLElement; stage: HTMLElement; world: HTMLElement; board: HTMLElement;
  rail: HTMLElement; tools: HTMLElement; layers: HTMLElement; zoom: HTMLElement; picked: HTMLElement;
}

const NAV = 56;

/**
 * Pulls the camera back as the reader scrolls: the hero is one board in a world, and the world
 * scales around a fixed point. Only transforms change, and only while the picture is moving.
 */
export function useCamera(find: () => Parts | null) {
  useEffect(() => {
    const parts = find();
    if (!parts) return;
    const { track, stage, world, board, rail, tools, layers, zoom, picked } = parts;
    const labels = [...world.querySelectorAll<HTMLElement>('.board-label')];
    let view = { scale: 0.3, x: 0, y: 0, room: 1 };
    let shown = -1;
    let stop: (() => void) | null = null;
    let rest = 0;

    function measure() {
      const docked = getComputedStyle(rail).getPropertyValue('--rail-side').trim() === 'right';
      const [w, h] = [stage.clientWidth, stage.clientHeight];
      const left = docked ? layers.offsetWidth : 0;
      const right = docked ? rail.offsetWidth : 0;
      const bottom = docked ? 0 : rail.offsetHeight;
      const top = tools.offsetHeight;
      const [bw, bh] = [board.offsetWidth, board.offsetHeight];
      const scale = Math.min(0.42, (w - left - right) / (3.02 * bw), (h - top - bottom) / (2.75 * bh));
      // Where the board ends up, and from that the point of the world that never moves.
      const endX = left + (w - left - right) / 2 - (bw * scale) / 2;
      const endY = top + (h - top - bottom) * 0.45 - (bh * scale) / 2;
      view = {
        scale,
        x: (endX - board.offsetLeft * scale) / (1 - scale),
        y: (endY - board.offsetTop * scale) / (1 - scale),
        room: Math.max(1, track.offsetHeight - stage.offsetHeight),
      };
      Object.assign(picked.style, { left: `${endX}px`, top: `${endY}px`, width: `${bw * scale}px`, height: `${bh * scale}px` });
      picked.dataset.size = `${bw} × ${bh}`;
      shown = -1;
    }

    const wanted = () => {
      const p = clamp((NAV - track.getBoundingClientRect().top) / view.room);
      return still() ? (p > 0.4 ? 1 : 0) : p;
    };

    function paint(p: number) {
      const zoomed = smooth(clamp((p - 0.04) / 0.74));
      const scale = Math.exp(lerp(0, Math.log(view.scale), zoomed));
      world.style.transform = zoomed ? `translate(${view.x * (1 - scale)}px, ${view.y * (1 - scale)}px) scale(${scale})` : '';
      for (const label of labels) label.style.transform = zoomed ? `scale(${1 / scale})` : '';
      const chrome = smooth(clamp((p - 0.16) / 0.4));
      tools.style.transform = `translateY(${(chrome - 1) * 102}%)`;
      layers.style.transform = `translateX(${(chrome - 1) * 102}%)`;
      zoom.textContent = `${Math.round(scale * 100)}%`;
      picked.dataset.on = String(zoomed > 0.985);
      board.dataset.far = String(zoomed > 0.12);
      stage.dataset.far = String(zoomed > 0.3);
    }

    function tick() {
      const to = wanted();
      if (shown < 0 || still()) shown = to;
      else shown = Math.abs(to - shown) < 0.0006 ? to : lerp(shown, to, 0.2);
      paint(shown);
      if (shown === to) {
        stop?.();
        stop = null;
        // At rest the world is drawn again at its real scale, so small text stays sharp. At full
        // size it keeps its layer, ready for the next scroll.
        if (shown > 0) rest = window.setTimeout(() => (world.style.willChange = ''), 160);
      }
    }

    function wake() {
      if (stop || (shown >= 0 && wanted() === shown)) return;
      clearTimeout(rest);
      world.style.willChange = 'transform';
      stop = onFrame(tick);
    }
    const remeasure = () => {
      measure();
      paint((shown = wanted()));
    };
    // Tabbing into the hero while it is small brings the camera back to it.
    const focus = () => {
      if (board.dataset.far === 'true') window.scrollTo({ top: track.offsetTop - NAV, behavior: 'instant' });
    };
    const visit = () => {
      if (board.dataset.far === 'true') window.scrollTo({ top: track.offsetTop - NAV, behavior: still() ? 'instant' : 'smooth' });
    };

    remeasure();
    world.style.willChange = 'transform';
    const sizes = new ResizeObserver(remeasure);
    sizes.observe(stage);
    sizes.observe(rail);
    addEventListener('scroll', wake, { passive: true });
    board.addEventListener('focusin', focus);
    board.addEventListener('click', visit);
    return () => {
      stop?.();
      clearTimeout(rest);
      sizes.disconnect();
      removeEventListener('scroll', wake);
      board.removeEventListener('focusin', focus);
      board.removeEventListener('click', visit);
    };
    // `find` reads refs, which are set for good once mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
