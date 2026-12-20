import Link from 'next/link';
import type { ReactNode } from 'react';
import { Diagram, Shot } from '@/components/shot';
import { macDownloadUrl, repoUrl } from '@/lib/shared';

const COMMENTS = `$ taste comments
2 open, 0 addressed (waiting for review), 0 closed

c1 [open] taste/pages/app/01-departures.html:16  <button.btn.btn-primary> "Schedule a departure"
  Too loud next to the title. Try the secondary style.

c2 [open] taste/pages/app/01-departures.html:20  <div.stat> "3 waiting for a pilot"
  This is the number dispatch acts on. Make it stand out.`;

const TREE = `taste/
  taste.json
  pages/
    app/
      01-departures.html   a draft
      02-settings.tsx      a React draft
      03-orders.live.json  your app's /orders
      layout.json          positions
    moodboard/
      board.png            a reference
      direction.note.md    a sticky note
  comments/
    c12.json               one comment
  tokens/
    color.tokens.json      DTCG tokens`;

const INSTALL = `npm install -g github:medpar/taste
taste agents install
cd your-project && taste init && taste open`;

function Code({ children, label }: { children: string; label: string }) {
  return (
    <pre aria-label={label} className="overflow-x-auto rounded-xl border border-fd-border bg-fd-card p-5 font-mono text-sm leading-relaxed text-fd-foreground">
      <code>{children}</code>
    </pre>
  );
}

function Section({ title, intro, children, id }: { title: string; intro: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <section id={id} className="mx-auto w-full max-w-6xl px-6 py-20 md:py-28">
      <div className="max-w-2xl">
        <h2 className="text-3xl font-semibold tracking-tight text-balance md:text-4xl">{title}</h2>
        <div className="mt-4 text-base leading-relaxed text-fd-muted-foreground">{intro}</div>
      </div>
      {children ? <div className="mt-12">{children}</div> : null}
    </section>
  );
}

function List({ items }: { items: [string, string][] }) {
  return (
    <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
      {items.map(([term, text]) => (
        <div key={term} className="border-t border-fd-border pt-4">
          <dt className="font-semibold">{term}</dt>
          <dd className="mt-1 text-fd-muted-foreground">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <section className="px-6 pt-20 text-center md:pt-28">
        <h1 className="mx-auto max-w-5xl text-[clamp(2.6rem,6.4vw,5.4rem)] font-semibold leading-[0.98] tracking-[-0.035em] text-balance">
          The design canvas your coding agent can use
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-fd-muted-foreground">
          Your screens live as small files in your repo. Comment on any element, and Claude Code, Codex or Gemini edits the file.
        </p>
        <div className="mt-9 flex flex-col items-center gap-4">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/docs/quickstart"
              className="rounded-lg bg-fd-primary px-5 py-2.5 font-medium text-fd-primary-foreground transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
            >
              Get started
            </Link>
            <a
              href={macDownloadUrl}
              className="rounded-lg border border-fd-border px-5 py-2.5 font-medium text-fd-foreground transition-colors duration-150 hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
            >
              Download for Mac
            </a>
          </div>
          <code className="font-mono text-sm text-fd-muted-foreground">npm install -g github:medpar/taste</code>
        </div>
      </section>

      <div className="relative mt-16 md:mt-20">
        <div aria-hidden className="absolute inset-x-0 top-[18%] bottom-0 bg-[var(--taste-ground)]" />
        <div className="relative mx-auto max-w-6xl px-6 pb-16 md:pb-24">
          <Shot name="canvas" alt="The Taste canvas: three screens of a harbour app with comment pins, a sticky note, the page list and the open comments" className="shadow-xl" />
        </div>
      </div>

      <Section
        title="From a comment to a change in the code"
        intro={
          <p>
            Point at what is wrong and say why. Your agent gets the file, the line and the element, changes it, checks it with a screenshot and says what it did. You
            look once and close it.
          </p>
        }
      >
        <Diagram name="review-loop" alt="A comment goes from open, when you write it, to addressed, when your agent has changed the file, to closed, when you accept it" />
        <div className="mt-16 grid gap-14 [&>*]:min-w-0">
          <div>
            <h3 className="font-semibold">What your agent reads</h3>
            <p className="mt-1 mb-4 text-fd-muted-foreground">Over MCP, or with the same command in any shell.</p>
            <Code label="Output of taste comments">{COMMENTS}</Code>
          </div>
          <div>
            <h3 className="font-semibold">What you review</h3>
            <p className="mt-1 mb-4 text-fd-muted-foreground">One comment at a time, with the agent&apos;s note. Enter closes, R sends it back.</p>
            <Shot name="review" alt="Review mode with the agent's note on an addressed comment" />
          </div>
        </div>
      </Section>

      <div className="bg-[var(--taste-ground)]">
        <Section
          title="Edit it like a design tool"
          intro={
            <p>
              The canvas renders real DOM with your own CSS, and every edit lands in the screen file. Pick any element, walk the tree with Tab and Enter, and change it
              the way you would in a design tool.
            </p>
          }
        >
          <Shot name="edit" alt="An element picked inside a screen with its name and size, the layer tree and the design panel" />
          <div className="mt-12">
            <List
              items={[
                ['Draw', 'Screens, rectangles and lines of text, written into the file inside the element you drew on.'],
                ['Change', 'Size with fixed, hug and fill, flex flow and alignment, radius, fill, border, shadow and type.'],
                ['Rearrange', 'Duplicate, delete and reorder elements; align, distribute and snap screens.'],
                ['Undo anything', 'Every change is one step back, including edits to the files.'],
              ]}
            />
          </div>
        </Section>
      </div>

      <Section
        title="Files are the design"
        intro={
          <p>
            There is no database and no binary document. A screen is an HTML or JSX file, a comment is a small JSON file, tokens are DTCG. Your agent reads them in
            one call, and git shows every change.
          </p>
        }
      >
        <Diagram name="how-it-fits" alt="You use the canvas and your agent uses files, the CLI or MCP; both work on the taste folder in your repository, which also renders your running app" />
        <div className="mt-14 grid items-start gap-10 [&>*]:min-w-0 lg:grid-cols-2">
          <Code label="The taste folder">{TREE}</Code>
          <List
            items={[
              ['Any agent can read it', 'Plain HTML, JSX, JSON and Markdown. No plugin, export or API key.'],
              ['Reviewed like code', 'Every move, edit and comment is a diff you can read, branch and revert.'],
              ['Built from your CSS', 'Drafts load your stylesheets and components, so porting one is a copy.'],
              ['Yours to keep', 'Nothing lives in a cloud. Delete Taste and the files still make sense.'],
            ]}
          />
        </div>
      </Section>

      <div className="bg-[var(--taste-ground)]">
        <Section
          title="Your design system, kept honest"
          intro={
            <p>
              Import tokens from your stylesheet, DTCG or Tokens Studio. Change one and every screen follows. Taste checks contrast and drift, and exports CSS,
              Tailwind v4, DTCG and a DESIGN.md your agent can read.
            </p>
          }
        >
          <Shot name="tokens" alt="The tokens panel with colour, type and spacing tokens and contrast checks" />
        </Section>
      </div>

      <Section
        title="Works with the agents you already use"
        intro={
          <p>
            One command registers the Taste MCP server with Claude Code, Codex, Gemini CLI, Antigravity and Cursor. Anything with a shell can use the
            <code className="mx-1 font-mono text-sm">taste</code>
            command.
          </p>
        }
      >
        <div className="grid items-start gap-10 [&>*]:min-w-0 lg:grid-cols-2">
          <Code label="Install">{INSTALL}</Code>
          <List
            items={[
              ['Local', 'One Node process on your machine, one dependency, no account.'],
              ['Your running app', 'Live screens show real routes, and sync tells you which changed.'],
              ['References', 'Paste images and notes next to the screens they are about.'],
              ['Mac app', 'An optional native window around the same canvas, for macOS 13 and newer. It updates itself.'],
            ]}
          />
        </div>
        <div className="mt-14 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link
            href="/docs/quickstart"
            className="rounded-lg bg-fd-primary px-5 py-2.5 font-medium text-fd-primary-foreground transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"
          >
            Read the quick start
          </Link>
          <a href={repoUrl} className="font-medium text-fd-primary underline-offset-4 hover:underline">
            Source on GitHub
          </a>
        </div>
      </Section>

      <footer className="border-t border-fd-border">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-fd-muted-foreground">
          <span>Taste, a design canvas for coding agents</span>
          <nav className="flex gap-6">
            <Link href="/docs" className="hover:text-fd-foreground">Docs</Link>
            <Link href="/docs/format" className="hover:text-fd-foreground">File format</Link>
            <a href={repoUrl} className="hover:text-fd-foreground">GitHub</a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
