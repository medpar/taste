'use client';

import { Board } from '../board';
import { Icon } from '../icons';
import { pick, undoAll, useComments } from './store';

/** The invitation to comment, something to practise on, and the lines each comment would write. */
export function CommentSection() {
  const { picking, threads } = useComments();
  const last = threads.findLast((t) => t.state !== 'work');
  return (
    <section className="part try" id="comment">
      <div className="try-text">
        <h2>Comment on this page</h2>
        <p className="lead">Pick any element below the canvas, this sentence included, and say what is wrong with it. It changes while you watch.</p>
        <div className="try-actions" data-no-pick>
          <button type="button" className="btn btn-main" onClick={() => pick(!picking)} aria-pressed={picking}><Icon name="comment" />{picking ? 'Stop picking' : 'Pick an element'}</button>
          {threads.length > 0 && <button type="button" className="btn" onClick={undoAll}>Undo everything</button>}
          <kbd>C</kbd>
        </div>
        <div className="file" data-no-pick>
          <div className="file-name">taste/pages/site/home.html{last?.lines.length ? <span>{last.state === 'undone' ? 'undone' : last.name}</span> : null}</div>
          {last?.lines.length
            ? <pre key={last.id} data-undone={last.state === 'undone' || undefined}>{last.lines.map((line, i) => <code key={i} data-kind={line.kind} style={{ '--i': i } as React.CSSProperties}>{line.text}</code>)}</pre>
            : <p>The lines your comment changes show up here. The red button is a good place to start.</p>}
        </div>
        <p className="try-note">The agent here is a small script that knows a few words. In Taste your own agent reads the comment, and it edits the file in your repo.</p>
      </div>
      <Board className="ticket-board" name="Harbour tour ticket">
        <div className="ticket" data-name="Ticket">
          <svg viewBox="0 0 320 150" aria-hidden="true">
            <circle cx="232" cy="52" r="26" className="ticket-sun" />
            <path className="ticket-far" d="M0 98 46 70l38 20 52-40 60 44 40-18 84 30v44H0Z" />
            <path className="ticket-sea" d="M0 104c27 0 27 8 53 8s27-8 53-8 27 8 54 8 27-8 53-8 27 8 53 8 27-8 54-8v46H0Z" />
            <path className="ticket-boat" d="M92 98h92l-13 20h-66ZM126 94V54l34 40ZM120 94V64L98 94Z" />
          </svg>
          <div>
            <h3>Evening harbour tour</h3>
            <p>Friday 20 December, 17:30</p>
            <p>Leaves from North 4, back before the tide turns</p>
            <span className="ticket-btn" data-name="Button">BOARD NOW!!!</span>
          </div>
        </div>
      </Board>
    </section>
  );
}
