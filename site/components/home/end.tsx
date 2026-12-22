import Link from 'next/link';
import { macDownloadUrl, repoUrl } from '@/lib/shared';
import { Command } from './copy';

const STEPS = [
  ['npm install -g github:medpar/taste', 'Puts the taste command on your computer. It needs Node 22 or newer.'],
  ['taste agents install', 'Adds Taste to Claude Code, Codex, Gemini CLI, Antigravity and Cursor.'],
  ['cd your-project && taste init && taste open', 'Makes the taste/ folder, reads the tokens in your stylesheet and opens the canvas.'],
];

/** How to get it, under which licence, and the way out. */
export function EndSection() {
  return (
    <section className="block on-deep end" id="install">
      <div className="wrap">
        <div className="install">
          <div className="part-head">
            <h2>Free, open source and on your computer</h2>
            <p className="lead">Taste has an MIT licence, so use it, change it and share it. There is no account to make and nothing to pay for.</p>
            <div className="hero-actions">
              <a className="btn btn-main" href={macDownloadUrl}>Download for Mac</a>
              <a className="btn" href={repoUrl}>Read the code</a>
            </div>
          </div>
          <ol>
            {STEPS.map(([command, text]) => <li key={command}><Command text={command} /><p>{text}</p></li>)}
          </ol>
        </div>
        <footer>
          <nav aria-label="Footer">
            <Link href="/docs">Docs</Link>
            <a href={repoUrl}>GitHub</a>
            <a href={`${repoUrl}/releases`}>Releases</a>
            <a href={`${repoUrl}/blob/main/LICENSE`}>MIT licence</a>
          </nav>
          <p aria-hidden="true">Taste</p>
        </footer>
      </div>
    </section>
  );
}
