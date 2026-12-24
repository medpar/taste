# Architecture

Why Taste is built the way it is. `AGENTS.md` says where things are;
`docs/FORMAT.md` is the on-disk contract.

## The problem

A coding agent that designs through a hosted design tool pays for every step:
each node is a tool call, each tool call is metered, the design lives in a
document the agent cannot grep, and a finished design still has to be
translated into the codebase by hand. The reviewer, meanwhile, wants to point
at a button and say "quieter" without writing a ticket.

## Three decisions

**Files are the design.** A project's canvas is a `taste/` folder of small
text files in its own repository: one file per screen, per comment, per token
set. An agent reads and edits them with the file tools it already has, so a
change to one screen costs one small read and one small edit, whatever the
size of the project. Git gives history, branches and review for free. There
is no database and no document format.

**The canvas renders the real thing.** An artboard is an iframe showing real
DOM: a draft that uses the project's own CSS classes and components, or a
route of the running app behind a local proxy. What is on the canvas is
already code, so bringing a design back is a port between two files that
share class names, not a translation from a drawing.

**One small local process.** A Node server on 127.0.0.1 serves the canvas,
watches the folder and pushes changes over server-sent events. The CLI and
the MCP server call the same functions; the Mac app is a window around the
same page. One runtime dependency (esbuild, used only for JSX screens), no
build step, no framework in the UI.

Running canvases are listed in `~/.taste/servers.json`. `taste open` starts
the server from the terminal (`serve --exit-when-idle`) and then opens the
app, which looks the project up in that list and shows the canvas it finds;
it starts a server of its own (`serve --exit-with-parent`) only when there is
none, as when it is opened from the Dock. For that the app carries a copy of
the runtime (`Contents/Resources/taste`), so it never reads its code from the
folder it was built in. A server started for a window
leaves 30 seconds after the last window stops listening, and takes its
Chrome with it.

The app has one window. Your designs and every canvas are pages of their
own servers, so moving between projects loads another page in that window:
the tab row (kept in `~/.taste/tabs.json`, served by every canvas at
`/api/home/tabs`) asks the app to show a project, and the app finds or
starts its canvas. In a browser the same tab goes to that canvas's address.

Tabs side by side (a split) show on `/split`, which every server serves like
`/home`: the page draws the tab row and puts each pane's canvas in a frame,
at the address `/api/home/open` gives for its project, with `?pane=1`. A
canvas in a pane draws no row. It tells the host page by `postMessage`
which page it shows and when it is clicked, and hands it what its row would
have done (go to a tab, close one, step); the host is the only page that
writes the row while a split is on screen. The host accepts messages only
from its own frames, and a canvas takes the pane role only under a page
served by this machine. Frames are never moved in the page, which would
reload them: the panes' order is CSS `order`.

## How a screen gets on the canvas

```
taste/pages/app/01-home.html ──► /frame/app/01-home.html ──► <iframe> on the stage
        (fragment)                wrapped with the project's      │
                                  styles, tokens.css and the      │ postMessage
taste/pages/app/02-list.tsx  ──►  frame agent; JSX bundled        ▼
        (JSX)                     by esbuild, React shared   hit tests, element rects,
                                                             content height, live tokens
taste/pages/app/03.live.json ──► proxy on its own port ──► the running app, with the
        (route)                   strips frame-blocking          frame agent injected
                                  headers
```

- **Line attributes.** When a draft is served, every element gets a
  `data-tl="<line>"` attribute. A comment's anchor stores the selector, the
  text, the layer name and the component chain; the digest an agent reads says
  `taste/pages/app/01-home.html:19 <button.primary> "Schedule"`. The line is
  resolved again on every read, so it follows edits.
- **Level of detail.** At most ten artboards are live iframes at once, and
  only those wide enough on screen to read. The rest are 1200px WebP
  thumbnails made by a headless Chrome that Taste starts on demand and closes
  when idle. A page with fifty screens costs fifty images until you zoom in.
- **Preview.** `/play` is a page of its own that shows one screen at real
  size, outside the canvas's scaled world, so it is never a stretched
  picture. The frame script's preview half (`rules.js`, `play.js`) wakes
  when the player asks: it turns clicks into trips between screens, moves
  the selection of tabs and nav items, and reports dead clicks and errors.
  The player loads the next screen behind the one on show and swaps them
  when it is ready, preloads the screens one click away, and reloads in
  place when the server says the file changed.
- **Tokens.** Every draft loads `/tokens.css` last. Editing a token in the
  panel writes the token file and sends the new value to the live frames, so
  the canvas repaints without a reload.

## Review

Comments move `open` → `addressed` → `closed`. The agent may only address
(saying what it changed); the person closes or reopens in a review queue
built for the keyboard. That split is what makes a batch of thirty comments
safe to hand over.

## Agents the canvas starts

Asking from the canvas starts the person's own Claude Code or Codex as a child
process of the canvas's server (`src/server/runner.js`), without a terminal
and with JSON output, which `src/agents/run.js` turns into steps the screen's
label shows. Nothing in it is a model call of Taste's own: the account, the
settings and the bill are those of the agent. At most three run at once and
never two on one screen. By default a run may write to `taste/` only, and an
agent on a task cannot start another. Before each run Taste keeps the design
files as they were, so what a task changed can be compared and undone. Closing
the canvas stops the agents it started; a server with one at work stays up.

## Live screens and sync

A live screen is a route of the running app. `taste sync` captures each one
again and compares it with the last run element by element, so "what changed
since I ported the design" is a list, not a hunt. A screen that differs is
loaded once more: what differs between those two loads moves by itself, and is
left out of the comparison from then on (`src/server/live.js`).

Screens of a deployed site keep themselves current while a canvas is open
(`src/server/follow.js`). Once a minute Taste reads one page of each site and
compares the names of the scripts and styles it loads, which a deploy changes.
When they do, every screen of the site is captured again and the frames on
show load again; otherwise a screen is captured again every quarter of an
hour. An app on this computer is left alone unless its source says
`"auto": true`. A screen that asks for a sign-in keeps its last good picture.

`taste fork` turns a live
screen into an HTML draft that keeps the app's class names, with the app's
CSS captured once into `taste/styles/<source>.css`.

## Agents

Any agent that can run a shell command can use Taste: the CLI prints compact
text meant to be read by a model. The MCP server exposes the same ten
operations for agents that prefer tools (about 4,000 characters of tool
definitions in total). Reading and editing designs never goes through either:
those are files.

## Sharing

Sharing has to keep the first rule: the files in the repository stay the
design. So a shared project is a second copy of the `taste/` folder, kept in
step with the first, not a document that moves to a server.

The copy lives on a relay that the owner deploys to their own Cloudflare
account (`cloud/`): a Worker, and one Durable Object per shared project.
The object runs Taste's own `core` and `server` code, unchanged. Wrangler
swaps `node:fs` for `cloud/src/memfs.js`, a synchronous file system held in
memory and written through to the object's SQLite, so the API, the frames
and the comment rules are the ones the local canvas uses. A screen in the
cloud is drawn from the same files, with the project's stylesheets, fonts
and images, which the owner's Taste uploads; JSX screens, which only the
owner's computer can bundle, are uploaded as the canvas drew them.

The owner's Taste is the bridge. A canvas server does it for its project; a
background process (`src/server/sync.js`, one per computer, started by the
app, a canvas, the MCP server or `taste account`) does it for every other
project in your designs, so an agent's edits reach the cloud with no canvas
open. Either holds a WebSocket to the project's object and sends each write
as the watcher sees it, gathered for a few milliseconds into one `put`
message the object answers once it has written the files and told everyone
looking (`src/server/channel.js`, `cloud/src/owner.js`); files over 256 KB
go by HTTP. The object sends what people changed there down the same
socket, with the bytes of small files. A write reaches people looking within
about the network's round trip. A socket that stops answering is dropped and
opened again, and a canvas that opens takes its project over from the
background process.

Signed in to a relay you own, Taste keeps a cloud copy of every project, not
only the shared ones: a private room, invite-only with nobody invited, that
sharing later opens up. The relay's front page lists them for the owner.

On every connection the owner's Taste compares fingerprints of three states,
here, in the cloud and at the last sync, so a side that changed while the
other was away wins cleanly; a live write carries the fingerprint it expects
there, so one that crossed a change made in the cloud is caught too. When
both changed, comments merge (every reply kept, the newer status) and any
other file keeps the local copy, with the cloud's screen saved in the
screen's history. The repository therefore always ends up with everyone's
work, and an agent never has to know a project is shared.

Presence (pointers, selections, following, which agents work and where) goes
over the object's hibernating WebSockets and is never written to a file. What
an agent was told, its steps and its folder stay on the owner's computer.
Links carry a 24-character key per role (owner, edit, comment); the object
checks the role on every request, and what needs the owner's computer
(Chrome, live apps, Finder) is refused in the cloud. Machine state stays
outside the project: the relay's address and key in `~/.taste/cloud.json`,
each project's room and keys in `~/.taste/shares.json`, both readable only by
the user.

The relay has to fit in Cloudflare's free plan, whose daily limits count every
request and every row, for the whole account. An object sleeps when nobody
talks to it and starts from nothing when it wakes, so its constructor reads
nothing, and what waking needs (the list of files, `/api/state`, the front
page's summary) is kept made in a few rows (`cloud/src/store.js`). Triggers
drop those rows when a file changes, whichever version of the code wrote it:
the files are the truth, and the rest can always be made again. A canvas alone
sends only pings, which the object answers asleep, and a hidden one leaves.

## Security

The server binds to 127.0.0.1. Requests that change anything must come from
the canvas's own origin, so another site open in the browser cannot write to
a project. Drafts load from a second port, which makes them another origin: a
script in a screen, written by an agent or by someone with an edit link, can
animate its own screen but cannot read the project's state, change a file or
start an agent (`src/server/origins.js`). It is a port and not another host
name because browsers put another site in a process of its own, and each step
of a zoom would wait for it. The canvas also refuses to be framed by a draft. Files are served only from inside the project, never dotfiles and
never source code. Live proxies listen on loopback and forward to the one
origin named in `taste.json`. When you signed in to that app for its captures,
its frames load with the same session: the proxy adds the cookies to what pages
of this machine read, never to a form or to another site, and never passes them
to the page. It answers only under its own address, so another site cannot
point a name at it.

On the relay, the Worker turns requests away before they wake an object:
too many from one address, links refused a moment ago, changes asked by
another site (`cloud/src/guard.js`). A project's links share a daily allowance
(`cloud/src/meter.js`), so one that leaks cannot use up the account; the
owner's Taste is not counted. With `SCREENS_HOST`, screens load from an address
of their own, with a key that opens only them, as drafts do here; without it, a
script in a screen runs on the canvas's origin.

## What Taste does not do

It is not a vector editor: there is no pen tool. Shapes are HTML and CSS,
edited on the canvas, by the agent, or by hand in the file. It does not host
anything and it has no accounts of its own: sharing runs on a relay you deploy yourself,
and people are known by the name they type.
