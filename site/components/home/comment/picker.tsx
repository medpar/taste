'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../icons';
import { nameOf, pickAt } from './element';
import { close, pick, send, target, undo, useComments } from './store';

interface Box { x: number; y: number; w: number; h: number }
const IDEAS = ['Bigger', 'Red', 'Quieter', 'Rounder', 'Serif', 'Tilt it', 'Remove it'];

/** Where an element is in the page, so what is drawn around it scrolls with it. */
function boxOf(el: HTMLElement): Box {
  const box = el.getBoundingClientRect();
  const kept = lastBox.get(el);
  if (!box.width && kept) return kept;
  const now = { x: box.left + scrollX, y: box.top + scrollY, w: box.width, h: box.height };
  lastBox.set(el, now);
  return now;
}
/** A removed element has no box; its reply stays where it was. */
const lastBox = new WeakMap<HTMLElement, Box>();
const place = ({ x, y, w, h }: Box): React.CSSProperties => ({ left: x, top: y, width: w, height: h });

/** Everything that floats over the page while someone comments on it. */
export function Picker() {
  const { picking, target: el, open, threads } = useComments();
  const [over, setOver] = useState<HTMLElement | null>(null);
  const [, redraw] = useState(0);
  const thread = threads.find((t) => t.id === open);
  const around = el ?? thread?.el ?? null;

  // C starts and stops, Escape steps out: the same keys as the canvas.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]');
      if (event.key === 'Escape' && (picking || around)) return close();
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() === 'c') {
        event.preventDefault();
        pick(!picking);
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [picking, around]);

  useEffect(() => {
    if (!picking || el) return;
    document.documentElement.dataset.picking = '';
    let at = 0;
    let current: HTMLElement | null = null;
    const hold = (found: HTMLElement | null) => {
      current = found;
      setOver(found);
    };
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(at);
      at = requestAnimationFrame(() => hold(pickAt(event.clientX, event.clientY)));
    };
    const click = (event: MouseEvent) => {
      if ((event.target as Element).closest?.('.ask, .picking, header, [data-no-pick]')) return;
      event.preventDefault();
      event.stopPropagation();
      const found = event.detail === 0 ? null : pickAt(event.clientX, event.clientY);
      if (found) target(found);
    };
    // Without a pointer: the arrows walk the elements in order and Enter picks one.
    const walk = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && current) {
        event.preventDefault();
        target(current);
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const all = [...document.querySelectorAll<HTMLElement>('.home .part :is(h2, h3, p, li, dt, dd, .btn, [data-name])')].filter((item) => item.offsetParent && !item.closest('[data-no-pick], .ask'));
      const down = event.key === 'ArrowDown';
      const near = current ? all.indexOf(current) : all.findIndex((item) => item.getBoundingClientRect().top > 80) - (down ? 1 : 0);
      const next = all[Math.min(all.length - 1, Math.max(0, near + (down ? 1 : -1)))];
      next?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      hold(next ?? null);
    };
    addEventListener('pointermove', move, { passive: true });
    addEventListener('click', click, true);
    addEventListener('keydown', walk);
    return () => {
      delete document.documentElement.dataset.picking;
      cancelAnimationFrame(at);
      removeEventListener('pointermove', move);
      removeEventListener('click', click, true);
      removeEventListener('keydown', walk);
      setOver(null);
    };
  }, [picking, el]);

  // The frame follows its element when the page is laid out again around it.
  useEffect(() => {
    if (!around) return;
    const again = () => redraw((n) => n + 1);
    const sizes = new ResizeObserver(again);
    sizes.observe(around);
    sizes.observe(document.body);
    return () => sizes.disconnect();
  }, [around]);

  const framed = around ?? over;
  const box = framed && framed.isConnected ? boxOf(framed) : null;
  return (
    <div className="ask">
      {box && framed!.offsetParent && (
        <div className="ask-frame" style={place(box)} data-work={thread?.state === 'work' || undefined} aria-hidden="true">
          {!thread && <><b>{nameOf(framed!)}</b><i>{`${Math.round(box.w)} × ${Math.round(box.h)}`}</i></>}
          <span /><span /><span /><span />
        </div>
      )}
      {picking && !el && (
        <div className="picking" role="status">
          <span className="picking-mouse">Click anything on the page to comment on it</span>
          <span className="picking-touch">Tap anything to comment on it</span>
          <button type="button" className="btn btn-small" onClick={close}>Stop</button>
        </div>
      )}
      {el && box && <Popover box={box} gap={30} key="composer"><Composer el={el} /></Popover>}
      {thread && box && thread.state !== 'work' && (
        <Popover box={box} key={thread.id} label="Reply" focus>
          <p className="ask-say"><span className="pin" data-state={thread.state === 'done' ? 'done' : 'open'}>{thread.id}</span>{thread.say}</p>
          <ul className="ask-said" role="status">{thread.said.map((line) => <li key={line}>{line}</li>)}</ul>
          <div className="ask-row">
            {thread.state === 'done' && <button type="button" className="btn btn-small" onClick={() => undo(thread.id)}>Undo</button>}
            <button type="button" className="btn btn-small" onClick={() => target(thread.el)}>Reply</button>
            <button type="button" className="btn btn-small" onClick={() => pick(true)}>Pick another</button>
            <button type="button" className="ask-close" onClick={close} aria-label="Close"><Icon name="close" size={15} /></button>
          </div>
        </Popover>
      )}
    </div>
  );
}

/** Opens under its element, or above it near the bottom of the window, and grows from that edge. */
function Popover({ box, gap = 14, label, focus, children }: { box: Box; gap?: number; label?: string; focus?: boolean; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<React.CSSProperties>({ opacity: 0 });
  const { x, y, w, h } = box;
  // The field it replaces had the focus; the reply takes it over, so the keyboard keeps its place.
  useEffect(() => {
    if (focus) root.current!.querySelector('button')?.focus({ preventScroll: true });
  }, [focus]);
  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height } = root.current!;
    const page = document.documentElement.clientWidth;
    const left = Math.min(Math.max(12, x), page - width - 12);
    const room = scrollY + innerHeight - (y + h);
    const above = room < height + 24 && y - scrollY > height + 80;
    const top = above ? y - height - gap : Math.min(y + h + gap, Math.max(scrollY + 70, scrollY + innerHeight - height - 14));
    setAt({ left, top, transformOrigin: `${Math.min(w / 2, 120)}px ${above ? '100%' : '0'}` });
  }, [x, y, w, h, gap, children]);
  return <div className="ask-pop" ref={root} style={at} role="dialog" aria-label={label ?? 'Comment'}>{children}</div>;
}

function Composer({ el }: { el: HTMLElement }) {
  const [say, setSay] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), [el]);
  const go = useCallback((text: string) => text.trim() && send(el, text.trim()), [el]);
  return (
    <form onSubmit={(event) => { event.preventDefault(); go(say); }}>
      <div className="ask-field">
        <input ref={field} value={say} onChange={(event) => setSay(event.target.value)} placeholder="What should change?" aria-label={`Comment on ${nameOf(el)}`} maxLength={120} autoComplete="off" />
        <button type="submit" disabled={!say.trim()} aria-label="Send comment"><Icon name="send" size={15} /></button>
      </div>
      <div className="ask-ideas">{IDEAS.map((idea) => <button type="button" key={idea} onClick={() => go(idea)}>{idea}</button>)}</div>
    </form>
  );
}
