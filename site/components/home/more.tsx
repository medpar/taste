const MORE: [string, string][] = [
  ['Live screens', 'Put the routes of your running app on the canvas, and see which ones changed.'],
  ['Every width', 'See one screen as a phone, a tablet and a desktop side by side.'],
  ['Moodboards', 'Paste images and notes next to the screens they are about. Your agent reads them.'],
  ['History', 'Compare any earlier version side by side and restore it with a click.'],
  ['Recipes', 'Save a request you repeat, such as “add the empty state”, and use it on any screen.'],
  ['Working together', 'Send a comment or an edit link. It runs on a relay in your own Cloudflare account.'],
  ['Screenshots', 'Right-click a screen to copy or save a picture of it.'],
  ['Quick actions', 'Press ⌘K to find any screen, page or command and run it.'],
  ['Other agents', 'Gemini, Cursor and Antigravity join through the MCP server and pick up your comments.'],
];

export function MoreSection() {
  return (
    <section className="block on-light" id="more">
      <div className="wrap more">
        <h2>Also on the canvas</h2>
        <dl>
          {MORE.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}
        </dl>
      </div>
    </section>
  );
}
