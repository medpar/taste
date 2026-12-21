'use client';

import { useState } from 'react';
import { Icon } from '../icons';
import { Departures, Phone } from '../tidewater';
import { FILES, type Entry } from './files';

/** The same file as the canvas shows it. */
function OnCanvas({ entry }: { entry: Entry }) {
  switch (entry.name) {
    case '01-departures.html':
      return <div className="seen-screen tw-box" data-quiet><Departures /></div>;
    case 'layout.json':
      return (
        <div className="seen-layout">
          <div className="tw-box"><Departures /></div><div className="tw-box" data-moved><Departures /></div><div className="tw-box"><Phone /></div>
        </div>
      );
    case 'direction.note.md':
      return <div className="seen-note">Harbour boards: big times, small everything else. Status is a dot and two words, never a coloured row.</div>;
    case 'c1.json':
      return (
        <div className="seen-comment">
          <p><span className="pin" data-state="done"><Icon name="check" size={12} /></span><b>Too loud next to the title.</b></p>
          <ul><li>Quieter button</li></ul>
          <span className="tw-box"><i>Schedule a departure</i></span>
        </div>
      );
    default:
      return <div className="seen-token"><i /><div><b>color-accent</b><span>#0b5f6a</span></div></div>;
  }
}

/** Two views of one file: the lines in the repo, and what they are on the canvas. */
export function FilesSection() {
  const [at, setAt] = useState(0);
  const entry = FILES[at];
  const folder = (name: string, depth = 0) => <li style={{ paddingLeft: depth * 16 }}><span><Icon name="folder" size={14} />{name}</span></li>;
  const file = (i: number) => (
    <li key={FILES[i].path} style={{ paddingLeft: FILES[i].depth * 16 }}>
      <button type="button" aria-pressed={i === at} onClick={() => setAt(i)}>{FILES[i].name}</button>
    </li>
  );
  return (
    <section className="part" id="files">
      <div className="part-head">
        <h2>Files are the design</h2>
        <p className="lead">Everything on the canvas is a small text file in your repo. Your agent edits it with the tools it has, and git keeps the history.</p>
      </div>
      <div className="files" data-no-pick>
        <ul className="tree">
          {folder('taste')}
          {folder('pages/app', 1)}
          {[0, 1].map(file)}
          {folder('pages/moodboard', 1)}
          {file(2)}
          {folder('comments', 1)}
          {file(3)}
          {folder('tokens', 1)}
          {file(4)}
        </ul>
        <div className="files-code">
          <div className="file-name">{`taste/${entry.path}`}</div>
          <pre key={entry.path} tabIndex={0} aria-label={entry.path}>{entry.lines.map((line, i) => <code key={i} data-kind={line.kind} style={{ '--i': i } as React.CSSProperties}>{line.text}</code>)}</pre>
          <p>{entry.what}</p>
        </div>
        <div className="seen" key={entry.name} aria-hidden="true"><OnCanvas entry={entry} /></div>
      </div>
    </section>
  );
}
