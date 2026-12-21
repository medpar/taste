'use client';

import { useEffect, useRef, useState } from 'react';
import { Board } from '../board';
import { Departures } from '../tidewater';
import { ACCENTS, START, textOn, toCss, toFile, type Tokens } from './model';

const RANGES = [
  { key: 'radius', label: 'Corners', min: 0, max: 24 },
  { key: 'text', label: 'Text', min: 13, max: 20 },
  { key: 'space', label: 'Spacing', min: 8, max: 26 },
] as const;

/** Four tokens that style this very page. Changing one rewrites its line in the file and restyles everything. */
export function TokensSection() {
  const [tokens, setTokens] = useState<Tokens>(START);
  const touched = useRef(false);
  const root = useRef<HTMLElement>(null);
  const reads = textOn(tokens.accent);

  useEffect(() => {
    const home = root.current?.closest<HTMLElement>('.home');
    if (!home) return;
    const panel = root.current!.querySelector('.tokens-panel')!;
    const anchor = panel.getBoundingClientRect().top;
    const css = toCss(tokens);
    for (const name of ['--accent', '--on-accent', '--radius', '--type', '--space']) {
      if (css[name]) home.style.setProperty(name, css[name]);
      else home.style.removeProperty(name);
    }
    // The page above grows or shrinks too; the controls stay under the pointer.
    if (touched.current) scrollBy({ top: panel.getBoundingClientRect().top - anchor, behavior: 'instant' });
  }, [tokens]);

  const put = <K extends keyof Tokens>(key: K, value: Tokens[K]) => {
    touched.current = true;
    setTokens((was) => ({ ...was, [key]: value }));
  };

  return (
    <section className="part" id="tokens" ref={root}>
      <div className="part-head">
        <h2>Change a token, and this page follows</h2>
        <p className="lead">Your colours, sizes and corners live in one small file. Every screen reads it, and so does your agent.</p>
      </div>
      <div className="tokens">
        <div className="tokens-panel" data-no-pick>
          <fieldset>
            <legend>Accent</legend>
            <div className="tokens-swatches">
              {ACCENTS.map(([name, hex]) => (
                <label key={hex} title={name}>
                  <input type="radio" name="accent" checked={tokens.accent === hex} onChange={() => put('accent', hex)} aria-label={name} />
                  <i style={{ background: hex }} />
                </label>
              ))}
              <label className="tokens-any" title="Any colour">
                <input type="color" value={tokens.accent} onChange={(event) => put('accent', event.target.value)} aria-label="Any colour" />
                <i />
              </label>
            </div>
            <p className="tokens-check" data-ok={reads.ratio >= 4.5}>{reads.name} text on it reads at {reads.ratio.toFixed(1)}:1{reads.ratio >= 4.5 ? '' : ', below the 4.5:1 that body text needs'}</p>
          </fieldset>
          {RANGES.map(({ key, label, min, max }) => (
            <label key={key} className="tokens-range">
              <span>{label}</span>
              <input type="range" min={min} max={max} value={tokens[key]} onChange={(event) => put(key, Number(event.target.value))} style={{ '--at': `${((tokens[key] - min) / (max - min)) * 100}%` } as React.CSSProperties} />
              <output>{tokens[key]}px</output>
            </label>
          ))}
          <button type="button" className="btn btn-small" onClick={() => setTokens(START)} disabled={!Object.keys(toCss(tokens)).length}>Reset the page</button>
        </div>
        <div className="file tokens-file" data-no-pick>
          <div className="file-name">taste/tokens/tokens.tokens.json</div>
          <pre>{toFile(tokens).map((line, i) => <code key={i} data-kind={line.changed ? 'add' : 'same'}>{line.text}</code>)}</pre>
        </div>
        <Board className="tokens-board" name="Departures" data-no-pick="">
          <div className="tw-box tokens-screen" aria-hidden="true"><Departures /></div>
        </Board>
      </div>
    </section>
  );
}
