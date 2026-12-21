import { Command } from './copy';
import { macDownloadUrl } from '@/lib/shared';

const MORE: [string, string, string?][] = [
  ['Quick actions', 'Find any screen, page or command and run it from the keyboard.', '⌘K'],
  ['Screenshots', 'Right-click a screen to copy or save a picture of it.'],
  ['Every width', 'See one screen as a phone, a tablet and a desktop side by side.'],
  ['Minimap', 'See the whole canvas in a corner and jump to any part of it.'],
  ['Live screens', 'Put the routes of your running app on the canvas, and see which ones changed.'],
  ['Variations', 'Ask for a few directions at once, look at them in a row and keep one.'],
  ['History', 'Compare any earlier version side by side and restore it with a click.'],
  ['Moodboards', 'Paste images and notes next to the screens they are about. Your agent reads them.'],
  ['Working together', 'Send a comment or an edit link. It runs on a relay in your own Cloudflare account.'],
];

export function MoreSection() {
  return (
    <section className="part more" id="more">
      <h2>Also on the canvas</h2>
      <dl>
        {MORE.map(([term, text, key]) => (
          <div key={term}><dt>{term}{key && <kbd>{key}</kbd>}</dt><dd>{text}</dd></div>
        ))}
      </dl>
    </section>
  );
}

const STEPS = [
  ['npm install -g github:medpar/taste', 'Puts the taste command on your computer. It needs Node 22 or newer.'],
  ['taste agents install', 'Adds Taste to Claude Code, Codex, Gemini CLI, Antigravity and Cursor.'],
  ['cd your-project && taste init && taste open', 'Makes the taste/ folder, reads the tokens in your stylesheet and opens the canvas.'],
];

export function InstallSection() {
  return (
    <section className="part install" id="install">
      <div className="install-text">
        <h2>Install it</h2>
        <p className="lead">Taste runs on your computer as one Node process. There is no account to make and nothing to pay for.</p>
        <a className="btn" href={macDownloadUrl}>Download for Mac</a>
      </div>
      <ol>
        {STEPS.map(([command, text]) => <li key={command}><Command text={command} /><p>{text}</p></li>)}
      </ol>
    </section>
  );
}
