'use client';

import { useEffect, useRef, useState } from 'react';
import { contrast, NAMES, PAIRS, START, toCss, toFile, type Tokens } from './model';

const RANGES = [
  { key: 'radius', label: 'Corners', min: 0, max: 24 },
  { key: 'text', label: 'Text', min: 14, max: 21 },
  { key: 'space', label: 'Spacing', min: 9, max: 24 },
] as const;

/** Tokens that style this very page. Changing one rewrites its line in the file and restyles everything. */
export function TokensSection() {
  const [tokens, setTokens] = useState<Tokens>(START);
  const touched = useRef(false);
  const root = useRef<HTMLElement>(null);
  const reads = contrast(tokens.ground, tokens.ink);

  useEffect(() => {
    const home = root.current?.closest<HTMLElement>('.home');
    if (!home) return;
    const panel = root.current!.querySelector('.tokens-panel')!;
    const anchor = panel.getBoundingClientRect().top;
    const css = toCss(tokens);
    for (const name of NAMES) {
      if (css[name]) home.style.setProperty(name, css[name]);
      else home.style.removeProperty(name);
    }
    // The page above grows or shrinks too; the controls stay under the pointer.
    if (touched.current) scrollBy({ top: panel.getBoundingClientRect().top - anchor, behavior: 'instant' });
  }, [tokens]);

  const put = (change: Partial<Tokens>) => {
    touched.current = true;
    setTokens((was) => ({ ...was, ...change }));
  };

  return (
    <section className="block on-light" id="tokens" ref={root}>
      <div className="wrap">
        <div className="part-head">
          <h2>Change a colour here and the whole page follows</h2>
          <p className="lead">Your colours, sizes and corners live in one small file. Every screen reads it, and so does your agent.</p>
        </div>
        <div className="tokens">
          <div className="tokens-panel">
            <fieldset className="pairs">
              <legend className="sr-only">Colours</legend>
              {PAIRS.map(([name, ground, ink]) => (
                <label key={name} title={name}>
                  <input type="radio" name="pair" checked={tokens.ground === ground && tokens.ink === ink} onChange={() => put({ ground, ink })} aria-label={name} />
                  <i style={{ background: ground, color: ink }}>Aa</i>
                </label>
              ))}
            </fieldset>
            <div className="tokens-own">
              <label><input type="color" value={tokens.ground} onChange={(event) => put({ ground: event.target.value })} />Ground</label>
              <label><input type="color" value={tokens.ink} onChange={(event) => put({ ink: event.target.value })} />Ink</label>
              <p>{reads < 4.5 ? `Hard to read, ${reads.toFixed(1)}:1` : `Easy to read, ${reads.toFixed(1)}:1`}</p>
            </div>
            {RANGES.map(({ key, label, min, max }) => (
              <label key={key} className="tokens-range">
                <span>{label}</span>
                <input type="range" min={min} max={max} value={tokens[key]} onChange={(event) => put({ [key]: Number(event.target.value) })} style={{ '--at': `${((tokens[key] - min) / (max - min)) * 100}%` } as React.CSSProperties} />
                <output>{tokens[key]}px</output>
              </label>
            ))}
            <button type="button" className="btn btn-small" onClick={() => put(START)} disabled={!Object.keys(toCss(tokens)).length}>Put it back</button>
          </div>
          <div className="tokens-file">
            <div>taste/tokens/tokens.tokens.json</div>
            <pre>{toFile(tokens).map((line, i) => <code key={i} data-changed={line.changed || undefined}>{line.text}</code>)}</pre>
          </div>
        </div>
      </div>
    </section>
  );
}
