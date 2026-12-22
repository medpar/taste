'use client';

import { useState } from 'react';
import { WAYS } from './phones';

/** Three variations of one screen. Keeping one drops the others, as it does on the canvas. */
export function ThreeSection() {
  const [kept, setKept] = useState<string | null>(null);
  const way = WAYS.find(({ id }) => id === kept);
  return (
    <section className="block on-paper" id="variations">
      <div className="wrap three">
        <div className="part-head">
          <h2>Ask for three, keep the one you like</h2>
          <p className="lead">Say what each version should try. Your agent draws them next to each other, and the one you keep replaces the original.</p>
          <p className="three-said" role="status">
            {way ? <>You kept “{way.say}”. The other two are in the trash. <button type="button" onClick={() => setKept(null)}>Bring them back</button></> : 'Pick one.'}
          </p>
        </div>
        <div className="ways">
          {WAYS.map(({ id, say, Phone }) => (
            <button type="button" key={id} className="way" data-state={kept ? (kept === id ? 'kept' : 'gone') : 'open'} disabled={!!kept && kept !== id} aria-pressed={kept === id} onClick={() => setKept(kept === id ? null : id)} aria-label={`Keep “${say}”`}>
              <span className="say" data-state={kept === id ? 'done' : undefined}>{say}</span>
              <span className="way-phone tw-box" aria-hidden="true"><Phone /></span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
