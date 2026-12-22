import { Wall } from './wall';

const FACTS = [
  ['Runs on your computer', 'Taste starts the Claude Code or Codex you already have and shows each step on the screen it is changing.'],
  ['Three at a time', 'Requests on different screens run side by side. The rest wait their turn, and you keep designing.'],
  ['Easy to take back', 'A run may only change the taste/ folder. Compare before and after, undo it, or reply with the next change.'],
];

export function CanvasSection() {
  return (
    <section className="block on-deep" id="delegate">
      <div className="wrap">
        <div className="part-head">
          <h2>Hand out five jobs and carry on designing</h2>
          <p className="lead">All your screens sit next to each other on one canvas. Press A on any of them, say what you want and choose who does it.</p>
        </div>
        <Wall />
        <dl className="facts">
          {FACTS.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
