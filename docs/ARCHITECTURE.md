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
  only those wide enough on screen to read. The rest are 720px WebP
  thumbnails made by a headless Chrome that Taste starts on demand and closes
  when idle. A page with fifty screens costs fifty images until you zoom in.
- **Tokens.** Every draft loads `/tokens.css` last. Editing a token in the
  panel writes the token file and sends the new value to the live frames, so
  the canvas repaints without a reload.

## Review

Comments move `open` → `addressed` → `closed`. The agent may only address
(saying what it changed); the person closes or reopens in a review queue
built for the keyboard. That split is what makes a batch of thirty comments
safe to hand over.

## Live screens and sync

A live screen is a route of the running app. `taste sync` captures each one
again and compares a signature of its DOM with the last run, so "what changed
since I ported the design" is a list, not a hunt. `taste fork` turns a live
screen into an HTML draft that keeps the app's class names, with the app's
CSS captured once into `taste/styles/<source>.css`.

## Agents

Any agent that can run a shell command can use Taste: the CLI prints compact
text meant to be read by a model. The MCP server exposes the same ten
operations for agents that prefer tools (about 4,000 characters of tool
definitions in total). Reading and editing designs never goes through either:
those are files.

## Security

The server binds to 127.0.0.1. Requests that change anything must come from
the canvas's own origin, so another site open in the browser cannot write to
a project. Files are served only from inside the project, never dotfiles and
never source code. Live proxies listen on loopback and forward to the one
origin named in `taste.json`.

## What Taste does not do

It is not a vector editor: there is no pen tool and no layer tree. Shapes are
HTML and CSS, edited by the agent (or by hand) in the file. It does not host
anything and it has no accounts; sharing a canvas is pushing a branch.
