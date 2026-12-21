import { Wall } from './wall';

const FACTS = [
  ['Runs on your computer', 'Taste starts the Claude Code or Codex you already have, without opening a terminal, and shows each step on the screen it is changing.'],
  ['Three at a time', 'Requests on different screens run side by side. The rest wait their turn.'],
  ['Stays in the design', 'A run may change the taste/ folder and nothing else. One switch lets it change your code too.'],
  ['Keeps the before', 'When it finishes, compare before and after, undo it, or reply to ask for the next change.'],
  ['Remembers what you ask', 'Save a request as a recipe, a small markdown file in taste/recipes, and use it on any screen.'],
  ['Works with the others', 'Gemini and Cursor join through the MCP server and pick up your comments with taste wait.'],
];

export function DelegateSection() {
  return (
    <section className="part" id="delegate">
      <div className="part-head">
        <h2>Give five screens to your agents at once</h2>
        <p className="lead">Press A or right-click a screen, say what you want and choose who does it. You keep designing while they work.</p>
      </div>
      <Wall />
      <dl className="facts">
        {FACTS.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}
      </dl>
    </section>
  );
}
