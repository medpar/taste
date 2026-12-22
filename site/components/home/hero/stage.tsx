'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { setMotion, still, useMotion } from '../motion';
import { rearrange, uncover } from './moves';
import { FILE, NOTES, type NoteId } from './notes';
import { Screen } from './screen';

/** Long enough to read "On it", short enough to click the next one. */
const WORK = 720;

/** One screen with five comments on it. A click hands a comment to the agent; the screen changes, and a second click takes it back. */
export function Stage() {
  const [on, setOn] = useState<Partial<Record<NoteId, boolean>>>({});
  const [busy, setBusy] = useState<Partial<Record<NoteId, boolean>>>({});
  const [near, setNear] = useState<NoteId | null>(null);
  const [last, setLast] = useState<NoteId | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const now = useRef(on);
  const [mine, setMine] = useState(false);
  const touched = useRef(false);
  const timers = useRef(new Map<NoteId, number>());
  const motion = useMotion();

  const land = useCallback((id: NoteId) => {
    const next = { ...now.current, [id]: !now.current[id] };
    now.current = next;
    const change = () => {
      setOn(next);
      setBusy((was) => ({ ...was, [id]: false }));
      setLast(id);
    };
    const note = root.current?.querySelector(`[data-note='${id}']`);
    if (!live.current || !note) return;
    if (id === 'night') uncover(live.current, note.getBoundingClientRect(), change);
    else rearrange(live.current, change);
  }, []);

  const press = useCallback((id: NoteId) => {
    if (timers.current.has(id)) return;
    // Taking a change back is instant; making one takes the agent a moment.
    if (now.current[id] || still()) return land(id);
    setBusy((was) => ({ ...was, [id]: true }));
    timers.current.set(id, window.setTimeout(() => {
      timers.current.delete(id);
      land(id);
    }, WORK));
  }, [land]);

  // The first comment lands by itself, once, so nobody has to guess what the notes do.
  useEffect(() => {
    const pending = timers.current;
    const show = still() ? 0 : window.setTimeout(() => {
      if (!touched.current && scrollY < 400) press('late');
    }, 1600);
    return () => {
      clearTimeout(show);
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
    };
  }, [press]);

  const said = NOTES.find((note) => note.id === last);
  const undone = said && !on[said.id];
  const count = NOTES.filter((note) => on[note.id]).length;
  return (
    <div className="stage" ref={root}>
      <div className="notes" role="group" aria-label="Comments on the screen">
        {NOTES.map((note) => {
          const state = busy[note.id] ? 'work' : on[note.id] ? 'done' : 'open';
          return (
            <button
              key={note.id} type="button" className="note" data-note={note.id} data-state={state} aria-pressed={!!on[note.id]} aria-label={`${note.say}. ${state === 'done' ? `${note.did}. Undo` : 'Send to your agent'}`}
              onClick={() => { touched.current = true; setMine(true); press(note.id); }}
              onPointerEnter={() => setNear(note.id)} onPointerLeave={() => setNear(null)} onFocus={() => setNear(note.id)} onBlur={() => setNear(null)}
            >
              <span key={state}>{state === 'work' ? 'On it' : state === 'done' ? note.did : note.say}{state === 'done' && <small>Undo</small>}</span>
            </button>
          );
        })}
      </div>
      <div className="stage-screen"><Screen on={on} near={near ?? (Object.keys(busy) as NoteId[]).find((id) => busy[id]) ?? null} ref={live} /></div>
      <div className="stage-file">
        <div className="stage-path"><span>{FILE}</span><span>{mine ? `${count} of ${NOTES.length} done` : 'Click any comment'}</span></div>
        {said ? (
          <pre key={`${said.id}${undone}`}>
            {said.cut && <code data-kind="cut">{undone ? said.add : said.cut}</code>}
            <code data-kind="add">{undone ? said.cut : said.add}</code>
          </pre>
        ) : <p>Click a comment. The agent changes this file, and the screen changes with it.</p>}
      </div>
      {motion !== 'moving' && (
        <p className="stage-motion">
          {motion === 'still' ? 'Your computer asks for less motion, so changes appear without moving.' : 'Motion is on for this page.'}{' '}
          <button type="button" onClick={() => setMotion(motion === 'still')}>{motion === 'still' ? 'Turn motion on' : 'Turn it off'}</button>
        </p>
      )}
    </div>
  );
}
