# Taste

A design canvas your coding agents can read and write.

Your screens are small files in a `taste/` folder inside your project. You
look at them on an infinite canvas, click an element and say what should
change, paste references next to it, and edit design tokens. Your agent
(Claude Code, Codex, Gemini, Cursor, anything with a shell) edits the same
files, then you review what it did in one pass.

- **Real DOM, not drawings.** Drafts use your project's own CSS and
  components, so a finished design is ported, not translated.
- **Your running app on the canvas.** Live screens render real routes;
  `taste sync` tells you which ones changed.
- **Comments attached to elements.** The agent gets the file, the line and
  the element for each one.
- **Design tokens** imported from CSS, DTCG or Tokens Studio; exported to
  CSS, Tailwind v4, DTCG and `DESIGN.md`; checked for contrast and drift.
- **Local and small.** One Node process, one dependency, no account.

## Install

Needs Node 22 or newer and, for thumbnails and screenshots, a Chrome-based
browser.

```bash
git clone git@github.com:medpar/taste.git && cd taste && npm install && npm link
```

```bash
taste agents install
```

The second command registers the MCP server with Claude Code, Codex, Gemini
CLI, Antigravity and Cursor. The Mac app is optional:

```bash
bash mac/build.sh --install
```

`taste open` starts the canvas from your terminal and shows it in the app, so
nothing asks for permission, and the canvas stops by itself half a minute
after you close the window.

Opened from the Dock or Finder instead, the app starts the canvas itself from
the copy of Taste it carries. A folder you open through Finder or File, Open
is readable without a question. macOS asks about Documents or Desktop once
when the app reopens a project there on its own, or when a project reads
outside its own folder (a `node_modules` linked from another checkout, say).
Rebuild the app after changing Taste's source, since it carries a copy.

## Use it in a project

```bash
cd your-project && taste init && taste open
```

`taste init` creates `taste/`, reads your tokens from the global stylesheet
and adds a pointer to your `AGENTS.md`. Then:

| You want | Do |
| --- | --- |
| Your current screens on the canvas | `taste discover` (Next.js routes) or `taste add live <page> /route` |
| A draft to redesign an existing screen | `taste fork <live screen>` |
| A new screen | Ask your agent; it writes `taste/pages/<page>/name.html` |
| Changes | Press `C`, click the element, type, Enter |
| The agent to act | "Read the Taste comments and fix them" (or the Copy prompt button) |
| To review | Press `R`: Enter accepts, `R` sends back with a note |
| The design in your codebase | Ask the agent to port the draft, then `taste sync` |

## On the canvas

| Key | Action |
| --- | --- |
| `V` `C` `N` `H` | Select, comment, note, hand |
| Space + drag, scroll | Pan |
| Pinch, ⌘ scroll, ⌘+ ⌘− | Zoom |
| ⇧1, ⇧2 | Fit everything, fit the selection |
| Click a selected screen | Pick an element: its file, line and styles |
| Double-click a screen | Use it: scroll, hover, click through states |
| ⌘V or drop | Paste an image as a reference, text as a note |
| `R` | Review the comments |
| `I` `T` | Inspect, tokens |
| ⇧S | Sync the live screens |

## Commands

`taste help` lists them all. The ones an agent uses most:

```
taste comments                 open comments with file, line and element
taste address c3 "what changed"
taste shot <screen>            render a screen to a PNG
taste sync                     capture live screens again, list what changed
taste fork <live screen>       an editable draft from a running screen
taste tokens [set|import|export|lint]
```

## More

- [AGENTS.md](AGENTS.md): how this repository is organised.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): why it is built this way.
- [docs/FORMAT.md](docs/FORMAT.md): the `taste/` folder, file by file.
