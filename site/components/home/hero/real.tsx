import Link from 'next/link';
import { macDownloadUrl } from '@/lib/shared';
import { Command } from '../copy';
import { Departures } from '../tidewater';

const TITLE = 'The design canvas your coding agent can use';
const TEXT = 'Your screens live as small files in your repo. Comment on any element, and Claude Code, Codex or Gemini edits the file.';

/** Words that arrive one after another, as an agent writes them. */
function Words({ text }: { text: string }) {
  return text.split(' ').map((word, i) => (
    <span key={i} style={{ '--i': i } as React.CSSProperties}>{word} </span>
  ));
}

/** The page after the review. This is the real hero: the one a reader without JS gets. */
export function Real({ step }: { step: number }) {
  const on = (pair: number) => ({ 'data-real': pair, 'data-on': step > pair });
  return (
    <div className="real">
      <h1 {...on(2)}><Words text={TITLE} /></h1>
      <p {...on(3)}><Words text={TEXT} /></p>
      <div className="real-actions" {...on(4)}>
        <Link href="/docs/quickstart" className="btn btn-main">Get started</Link>
        <a href={macDownloadUrl} className="btn">Download for Mac</a>
        <Command text="npm install -g github:medpar/taste" />
      </div>
      <div className="real-screen tw-box" aria-hidden="true" {...on(5)}><Departures /></div>
    </div>
  );
}
