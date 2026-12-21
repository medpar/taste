/** The page as a generator would write it. Decoration only: never read out, never focusable. */
const CARDS = [
  ['🚀', 'Blazing Fast', 'Experience lightning-fast performance that scales with you.'],
  ['🎨', 'Beautiful by Design', 'Stunning, modern interfaces your users will love.'],
  ['🤖', 'AI-Powered', 'Leverage cutting-edge AI to unlock your potential.'],
];

export function Slop({ step = 0 }: { step?: number }) {
  const on = (pair: number) => ({ 'data-slop': pair, 'data-on': step <= pair });
  return (
    <div className="slop" aria-hidden="true" data-plain={step > 0 || undefined}>
      <div className="slop-pill" {...on(1)}>✨ Introducing Taste AI 2.0 →</div>
      <div className="slop-title" {...on(2)}>
        <span className="slop-white">Supercharge Your Design Workflow</span>
        <span className="slop-violet">Supercharge Your Design Workflow</span>
        <i className="slop-pick" />
      </div>
      <div className="slop-text" {...on(3)}>
        <span>The all-in-one platform that empowers teams to seamlessly build beautiful experiences, faster than ever.</span>
        <i className="slop-pick" />
      </div>
      <div className="slop-buttons" {...on(4)}>
        <span>Get Started Free</span>
        <span>Book a Demo</span>
      </div>
      <div className="slop-cards" {...on(5)}>
        {CARDS.map(([emoji, title, text]) => (
          <div key={title}><b>{emoji}</b><strong>{title}</strong><span>{text}</span></div>
        ))}
      </div>
    </div>
  );
}
