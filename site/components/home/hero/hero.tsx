import Link from 'next/link';
import { macDownloadUrl } from '@/lib/shared';
import { Command } from '../copy';
import { Stage } from './stage';

export function Hero() {
  return (
    <section className="block on-paper hero">
      <div className="wrap">
        <h1>Point at what’s wrong and your agent fixes it</h1>
        <div className="hero-under">
          <p className="lead">Taste is a design canvas that lives in your repo. Click anything on a screen, say what should change, and Claude Code or Codex edits the file.</p>
          <div className="hero-actions">
            <Link className="btn btn-main" href="/docs/quickstart">Get started</Link>
            <a className="btn" href={macDownloadUrl}>Download for Mac</a>
            <Command text="npm install -g github:medpar/taste" />
          </div>
        </div>
        <Stage />
      </div>
    </section>
  );
}
