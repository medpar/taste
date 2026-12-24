<p align="center">
  <img src="ui/icon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Taste</h1>

<p align="center">
  <strong>The design canvas your coding agent can use.</strong><br>
  Your screens live as small files in your repo. Comment on any element, and
  Claude Code, Codex or Gemini edits the file.
</p>

<p align="center">
  <a href="https://medpar.github.io/taste/docs/quickstart/">Quick start</a> ·
  <a href="https://medpar.github.io/taste/docs/">Documentation</a> ·
  <a href="https://medpar.github.io/taste/">Website</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/public/shots/canvas-dark.webp">
  <img src="site/public/shots/canvas-light.webp" alt="The Taste canvas: a screen of a harbour app with comment pins, the page list and the open comments">
</picture>

## Why Taste

Design tools keep your screens in their own cloud, in their own format. Your
coding agent can't open them, so every design goes through a hand-off and gets
rebuilt by hand.

Taste keeps each design as a small file in a `taste/` folder in your project:
a screen is HTML or JSX that uses your own CSS, a comment is a JSON file, your
tokens are DTCG. You see and edit them on an infinite canvas. Your agent edits
the same files with the tools it already has. Nothing is translated, nothing
is metered, and `git diff` shows every change.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/public/diagrams/how-it-fits-dark.svg">
  <img src="site/public/diagrams/how-it-fits-light.svg" alt="You use the canvas and your agent uses files, the CLI or MCP; both work on the taste folder in your repository, which also renders your running app">
</picture>

## From a comment to a change in the code

Point at what is wrong and say why. Your agent gets the file, the line and
the element, changes it, checks it with a screenshot and says what it did.
You look once and close it.

Work in rounds: your agent runs `taste wait` in the background, you comment
on the canvas and press Send, and it gets the comments the moment you do.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/public/diagrams/review-loop-dark.svg">
  <img src="site/public/diagrams/review-loop-light.svg" alt="A comment goes from open, when you write it, to addressed, when your agent has changed the file, to closed, when you accept it; reopening sends it back">
</picture>

```
$ taste comments
2 open, 0 addressed (waiting for review), 0 closed

c1 [open] taste/pages/app/01-departures.html:16  <button.btn.btn-primary> "Schedule a departure"
  Too loud next to the title. Try the secondary style.

c2 [open] taste/pages/app/01-departures.html:20  <div.stat> "3 waiting for a pilot"
  This is the number dispatch acts on. Make it stand out.
```

## Give work to several agents at once

Select a screen, press `A` and say what you want. Taste starts the Claude Code
or Codex you already have, in the background, and the screen shows each step.
Run three at a time, try several directions side by side, compare before and
after, undo a whole task, or reply to ask for more. Requests worth keeping
become recipes, small files your team shares. It works from the terminal too:

```bash
taste ask "Make the late boat obvious" --on departures
```

## Edit it like a design tool

The canvas renders real browser DOM, and every edit lands in the screen file.
Pick any element, walk the tree with Tab and Enter, and change its size,
layout, spacing, radius, fill, border, shadow and type. Draw screens,
shapes and text; duplicate, reorder and delete; undo anything.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/public/shots/edit-dark.webp">
  <img src="site/public/shots/edit-light.webp" alt="An element picked inside a screen with its name and size, the layer tree on the left and the design panel on the right">
</picture>

## What else it does

- **Back to your code.** Change a screen on the canvas, then ask your agent
  to bring it into the code: `taste changes` shows it every edit since the
  last commit, line by line.
- **Briefs.** Each page can have a `brief.md` saying who it is for and the
  direction. Your agent reads it before it designs there.
- **Variations.** Ask for a few directions at once. Each becomes a copy
  below the screen; your agent fills them in, you keep one.
- **History.** Every screen keeps its earlier versions. Compare one side by
  side, swipe between them, or flip, and restore it with one click.
- **Every width.** See a screen at phone, tablet and desktop width side by
  side, live, with what overflows marked.
- **Screenshots.** Right-click a screen, an element or the canvas to copy or
  save a sharp picture of it.
- **Live screens.** Put your app's routes on the canvas. Those of a deployed
  site update by themselves after each deploy, and Taste marks what changed.
- **Fork to redesign.** `taste fork` turns a live screen into an editable
  draft with your app's own class names.
- **Design tokens.** Import from CSS, DTCG or Tokens Studio. Edit them in a
  searchable list, switch every screen between light and dark, and rename a
  token everywhere it is used. Export CSS, Tailwind v4, DTCG and a
  `DESIGN.md`. Check contrast and drift.
- **Comments that carry context.** Paste a screenshot or drop a file into a
  comment, and `@` a screen, element, page, component or token so your agent
  knows exactly what you mean.
- **Moodboards.** Paste images and notes next to the screens they are about;
  your agent reads them with `taste refs`.
- **Your designs.** The Mac app opens on every project you worked on, with
  thumbnails. Open one, archive it, or move its `taste/` folder to the
  Trash. In a browser, run `taste home`.
- **Tabs across projects.** Pages from any project open in tabs in one
  window; ⌘-click a page for a new tab. Move between a redesign and the
  live app, or between two projects, with a click.
- **Side by side.** Drag a tab to the side of the canvas, or choose Open to
  the side, and work on up to four pages at once, from one project or
  several, each pane a whole canvas you can resize.
- **Share and work together.** Send a comment link or an edit link. People
  see the canvas live with everyone's pointers, comment and edit, also while
  your computer is off, and their changes come back to your files. It runs on
  a relay you deploy once to your own Cloudflare account.
- **Watch your agent work.** A light runs around the screen your agent is
  editing, for you and everyone in the project, and the screen repaints when
  it is done. The AI circle at the top says which agent works, on what and from
  where, and follows it from screen to screen. Send comments to the chat you
  already have open, or let Taste start agents in the background.
- **Local and light.** One Node process, one dependency, no account.

## Quick start

You need Node 22 or newer. Thumbnails, screenshots and live screens use a
Chrome-based browser, which Taste finds on its own.

```bash
npm install -g github:medpar/taste
```

```bash
taste agents install
```

```bash
cd your-project && taste init && taste open
```

`taste agents install` registers the Taste MCP server with Claude Code,
Codex, Gemini CLI, Antigravity and Cursor. `taste init` creates `taste/`
with a guide for agents and reads your tokens from your global stylesheet.
Then ask your agent for a screen, or run `taste discover` to put your
Next.js routes on the canvas.

The Mac app is optional: [download Taste.dmg](https://github.com/medpar/taste/releases/latest/download/Taste.dmg),
drag it to Applications, and it updates itself from then on. It runs on
macOS 13 or newer, Apple silicon or Intel, and carries its own Node. See
[Mac app](https://medpar.github.io/taste/docs/mac-app/) for the first time
you open it.

To work on Taste itself, clone the repository and run
`npm install && npm link` in it. `bash mac/build.sh --install` builds the
Mac app from source.

## On the canvas

| Key | Action |
| --- | --- |
| `A` | Ask your agent, about what is selected |
| `⌘K` | Quick actions: any command, screen or recipe by name |
| `V` `H` `Z` | Move, hand, zoom |
| `F` `R` `O` `L` `T` | Draw a screen, a rectangle, an ellipse, a line, a line of text |
| `C` `N` | Comment, sticky note |
| Click inside a screen, double-click to go in | Pick an element inside it |
| `⇧`-click, `⌘`-drag | Pick several, then align `⌥A` `⌥H` `⌥W` `⌥V` or group `⌥⌘G` |
| Drag a picked element | Move it in its flow, or anywhere when absolute |
| `⇧⌘L` `⇧⌘H` | Lock or hide elements, screens and pages |
| `⇧⌘C` `⇧C` | Copy a screenshot of the selection, or of an area |
| `W` `M` `⌃G` | Every width, minimap, layout grid |
| `P` | Preview a screen as in a browser: links and buttons go between screens, any window size, dead links and errors show |
| `⌃Tab` `⌘W` | Next tab, close the tab (Mac app) |
| `↓` `↑` | Next, previous screen, after a click in the left panel |
| `Tab` `⇧Tab` `Enter` `⇧Enter` | Next, previous, into, out of the element |
| `⌘D` `⌫` `↑` `↓` | Duplicate, delete, reorder the element |
| `⌘Z` `⇧⌘Z` | Undo, redo |
| `⇧1` `⇧2` `⌘0` | Fit everything, fit the selection, actual size |
| `⇧R` | Review what your agent addressed |
| `⌥1` `⌥2` `⌥3` | Design, components, tokens |
| `I` | Inspect |
| `⇧S` | Sync the live screens |
| `⇧H` | Compare a screen with its earlier versions |
| `⇧V` | Variations of a screen |
| Click an avatar, `Esc` | Follow someone in a shared project, stop |

The full list is in the [canvas docs](https://medpar.github.io/taste/docs/canvas/).

## For agents

An agent works on Taste the way it works on code: it reads and edits files.
The CLI and the MCP server cover what a file cannot do.

```
taste comments                 open comments with file, line and element
taste address c3 "- what changed"
taste changes [--since ref]    design edits since a commit, with a diff of each screen
taste history <item>           earlier versions of a screen; print or restore one
taste variant <item> "label"   variations of a screen, one per direction, below it
taste brief [page]             a page's brief: who it is for and the direction
taste ask "…" [--on <screen>]   give a task to an agent on this computer
taste tasks                    the tasks agents are on, and how they ended
taste wait                     listen: returns the comments you send from the canvas
taste shot <screen>            render a screen to a PNG and look at it
taste inspect <screen> [sel]   the layer tree, or one element's styles and tokens
taste sync                     capture live screens again, list what changed
taste fork <live screen>       an editable draft from a running screen
taste tokens [set|rename|import|export|lint]
taste share                    whether the project is shared, and its two links
taste account [--sign-in]       who you share as: sign in with a code by email
taste copies [--on|--off]      a private cloud copy of every project, on your relay
taste tools                    the 52 MCP tools: read, write, pages, export, kit, review
```

The MCP covers every tool of Paper's MCP, mapped onto files: read a screen as
a layer tree, find elements by text or token, change styles, text and the
tree element by element, create pages and screens, export, and edit the
component kit. See [Ask your agent](https://medpar.github.io/taste/docs/asking/), [Agents](https://medpar.github.io/taste/docs/agents/) and the
[command reference](https://medpar.github.io/taste/docs/cli/).

## More

- [Documentation](https://medpar.github.io/taste/docs/)
- [docs/FORMAT.md](docs/FORMAT.md): the `taste/` folder, file by file. Other
  projects commit these files, so it is a stable contract.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): why it is built this way.
- [AGENTS.md](AGENTS.md): how this repository is organised, for people and
  agents working on Taste.

## Licence

[MIT](LICENSE). The website's fonts, Absans and Ronzino, are by Collletttivo under
the SIL Open Font License; their licences sit next to them in `site/app/fonts/`.
