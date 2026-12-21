'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';

/** A command with a copy button. The text is selectable, so it works with JS off too. */
export function Command({ text, size }: { text: string; size?: 'small' }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 1600);
  }

  return (
    <div className="cmd" data-size={size}>
      <code>{text}</code>
      <button type="button" onClick={copy} aria-label={`Copy ${text}`} data-state={state}>
        <span className="cmd-icons"><Icon name="copy" size={15} /><Icon name="check" size={15} /></span>
      </button>
      <span className="sr-only" role="status">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy. Select the text instead.' : ''}</span>
    </div>
  );
}
