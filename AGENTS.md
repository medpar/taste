# Taste: agent instructions

Read this first. It is the whole picture of the repo. `docs/ARCHITECTURE.md`
has the reasoning and `docs/FORMAT.md` the on-disk format, when a task needs
them.

## What Taste is

Taste is a local design canvas that coding agents can read and write. A project
keeps its designs as small files in a `taste/` folder inside its own repo. A
person looks at them on an infinite canvas, leaves comments on elements, pastes
references, and edits design tokens. An agent edits the same files with its
normal file tools and uses the `taste` CLI (or the MCP server) only for what
files cannot do: screenshots, the comment digest, syncing live screens, tokens.

It replaces a paid, metered design tool. Three rules follow from that and
decide most questions:

1. **Files are the design.** No database, no binary document, no hidden state.
   Anything worth keeping is a small text file an agent can read in one call.
2. **The canvas renders real browser DOM.** A screen uses the project's own CSS
   and components, so bringing it back to the codebase is a copy, not a
   translation.
3. **Light and fast.** One runtime dependency (esbuild, only for JSX screens).
   No UI framework, no build step, nothing running that is not needed.

## Layout

| Path | What it is |
| --- | --- |
| `CLAUDE.md`, `GEMINI.md` | One line each: they import this file, so every agent reads the same instructions. Edit `AGENTS.md`, never those. |
| `.claude/launch.json` | The preview servers of the Claude desktop app: the demo project on port 4600, the website on port 3000. |
| `bin/taste.js` | CLI entry point. |
| `src/cli/` | Argument parsing and the `serve` and `open` commands. Thin: logic lives in `core` and `ops`. |
| `src/ops/` | What a command does, written once: review, canvas, tokens, and asking agents (`tasks.js`). The CLI and the MCP both call these. `report.js` tells the canvas what an agent does, from the tool it calls. `settle.js` closes the gaps on pages where an agent added or removed screens. `remote.js` talks to a running canvas. |
| `src/core/` | The model. Project scan, layout, comments, HTML and JSX rendering, Chrome (CDP), screenshots, sync, fork, tokens, sharing (`share.js`: what syncs and how two copies merge; `relay.js`: the relay's client; `account.js`: your account on the relay, in `~/.taste/account.json`), the screens of a page in rows (`rows.js`, `layout.js`), tasks given to agents (`tasks.js`), who works from outside the canvas and on what (`sessions.js`) and recipes (`recipes.js`). No HTTP server in here. |
| `src/core/tokens/` | Token store, CSS and JSON import, exports (CSS, Tailwind v4, DTCG, DESIGN.md), checks. |
| `src/server/` | The local HTTP server: UI, JSON API, frames, live-source proxy, file watcher, server-sent events. `live.js` captures the live screens and signs in to their apps, `follow.js` decides when they are due. `share.js` keeps a shared project's cloud copy in step and `share-routes.js` answers the Share dialog; `uploads.js` sends what the cloud cannot make; `account.js` signs you in. `channel.js` is the socket files travel on; `sync.js` the background process that keeps the cloud copy of every project no canvas has open, started by `background.js`. `runner.js` runs the agents the canvas starts and `origins.js` keeps drafts on a port of their own, away from the API. |
| `src/mcp/` | The stdio MCP server. Tools call the same `core` functions as the CLI. `args.js` reads what agents send, also when its shape is a little off. |
| `src/agents/` | Registers the MCP with Claude Code, Codex, Gemini, Antigravity and Cursor (`install.js`). `run.js` is how the canvas starts Claude Code and Codex by itself, `steps.js` what their steps read like and `who.js` names an agent and the app it runs in, `thread.js` the chat it works from. |
| `ui/` | The canvas. Plain ES modules and CSS, served as they are. |
| `ui/js/collab/` | Sharing: the Share dialog and avatars (`share.js`), who can open the links (`access.js`), and pointers, selections and following (`presence.js`). `ui/js/cloud.js` says whether the canvas is a cloud copy and what its link may do; `ui/js/account.js` is your account, for the dashboard and the canvas. |
| `ui/js/agent/` | Giving work to agents: the Ask bar (`ask.js`), the tasks (`tasks.js`), every agent at work in one shape (`at-work.js`), where the comments you send go, a chat or the background, and how that is set (`send-to.js`), their details and the AI circle that opens them (`details.js`, `rows.js`), what a screen's label says meanwhile (`live.js`) and saving recipes. |
| `ui/js/commands.js`, `ui/js/palette.js`, `ui/js/menu.js` | Every command by name, the quick actions (⌘K) that find them, and the menus. |
| `ui/js/split/` | Tabs side by side: the row as data (`model.js`), dragging a tab (`drag.js`), the `/split` page that holds the panes (`host.js`, `resize.js`, `ui/split.html`), and a canvas's side when it is a pane (`pane.js`). |
| `ui/js/canvas/` | The stage: camera, items, live frames and thumbnails (`stage.js`), pointer input (`pointer.js`), presses inside a screen (`press.js`), boxes (`marquee.js`), element corners (`handles.js`), align, lock, group and the other commands on picked elements (`arrange.js`), modes and commands (`view.js`), preview (`preview.js`), the comment and note tools, shapes and zoom (`shapes.js`), screenshots (`capture.js`), every width (`widths.js`), the minimap and the layout grid. |
| `ui/js/panels/design/` | The design panel's sections; `fill.js`, `gradient.js` and `shader.js` are fills, gradients and shader fills. |
| `ui/js/panels/` | Toolbar, sidebar, the arrow keys in it (`side-keys.js`), the heights of its lists (`side-parts.js`), the Live app section's controls (`live.js`), and the right panel's tabs: comments, tasks, review, tokens, inspect. |
| `ui/home.html`, `ui/js/home/` | Your designs: the dashboard the Mac app opens on and `taste home` serves. Its list is `~/.taste/projects.json` (`src/core/home.js`), its server `src/server/home.js`. |
| `ui/js/frame/` | The scripts injected into every artboard iframe as `/frame-agent.js`, listed in `scripts.js`: `look.js` (motion and themes), `shaders.js` (the WebGL runtime that draws `data-shader` fills), `place.js` (which element a click picks, where a drag lands), `rules.js` and `play.js` (in the preview: what a click means, which screen a name opens, hotspots, errors) and `agent.js` (hit-testing, anchors, size). |
| `ui/play.html`, `ui/js/play/` | The preview, served at `/play`: a screen at real size in a browser-like window (`viewport.js`), its bar (`bar.js`) and the history, loading and live reload (`main.js`). The canvas opens it over itself (`ui/js/canvas/preview.js`). |
| `mac/` | The macOS shell: a small Swift app around the same canvas. `build.sh` builds it; `--release` builds the one people download (Apple silicon and Intel, its own Node, Sparkle for updates, only committed files) and `package.sh` turns that into a release. `vendor.sh` pins Sparkle and Node by version and SHA-256, and holds the update feed and its public key. |
| `cloud/` | The relay for sharing: a Cloudflare Worker with one Durable Object per shared project, which runs Taste's own `core` and `server` code over a file system kept in the object's SQLite (`memfs.js`, swapped in for `node:fs` by wrangler's `alias`). Accounts sign in through Cloudflare Access (`auth.js`, `access.js`) and live in one more Durable Object (`accounts.js`); `members.js` is who may open a room. Cloudflare's free plan counts every row and request: `store.js` keeps a room's files in few rows, `guard.js` turns requests away before a room wakes and `meter.js` caps a project's links by the day. A room's constructor reads nothing. Its own `package.json` (wrangler); nothing in Taste depends on it. |
| `examples/demo/` | A sample project used by `npm run demo` and the tests. |
| `test/` | `node --test` suites: tokens, canvas files, the server and the MCP. |
| `site/` | The website and docs (Fumadocs on Next.js, a static export). Its own `package.json`; nothing in Taste depends on it. `content/docs/` holds the docs, `components/home/` the home page, one folder per section; `format.md` is generated from `docs/FORMAT.md`. `npm run shots` and `npm run diagrams` redraw the images the README uses too. |
| `.github/workflows/site.yml` | Builds `site/` and publishes it to GitHub Pages on every push to `main`. |
| `.github/workflows/release.yml` | A `v*` tag that matches `package.json` builds the Mac app and publishes a GitHub release: `Taste.dmg`, the update archive and the signed `appcast.xml` the installed apps read. |

## How to work here

- Keep files small and single-purpose. A module that passes about 300 lines is
  asking to be split. Agents work on this repo too, and small files are cheaper
  to read and safer to edit.
- No new runtime dependency without a reason written in the commit message.
  Node's standard library covers HTTP, file watching, WebSocket and tests.
- No build step. The server is plain ESM with JSDoc types; the UI is plain ES
  modules. If a change needs a bundler, find another way.
- `core` never imports from `server`, `cli` or `mcp`. The CLI and the MCP are
  two faces of the same functions; add a capability to `core` first, then
  expose it in both.
- The on-disk format is a public contract (other projects commit these files).
  Change `docs/FORMAT.md` in the same commit as any format change, and keep
  reading the old shape.
- Run `npm test` before committing. For UI changes, run `npm run demo` and look
  at the canvas in a browser; do not ship a UI change you have not seen.
- Write for the person using it: sentence case, plain verbs, no marketing copy
  in the interface.
- When a change alters what a person sees or types (a tool, a shortcut, a
  command, a panel), update the page in `site/content/docs/` that describes
  it, and the README if it lists it.

## UI rules

The canvas is a tool, and the design on it is the content. The chrome stays
quiet.

- System font, 13px controls and 12px meta. No webfonts.
- One accent for selection, one colour per comment status. Colour always
  reports state; it never decorates.
- No cards inside cards, no pill-shaped controls, no gradients, no decorative
  icons. An icon appears only where a tool needs one, and it has a tooltip
  with its shortcut.
- Every control has a hover, a focus-visible and a disabled state. Motion is
  short (140 to 200 ms), answers an action, and is off under
  `prefers-reduced-motion`.
- Light and dark follow the system.

## Commands

```bash
npm install          # once
npm test             # core tests
npm run demo         # the sample project on http://127.0.0.1:4600
npm run mac          # build mac/build/Taste.app
node bin/taste.js help
cd site && npm install && npm run dev   # the website, on Node 22.18 or newer
```

The installed app carries a copy of `bin/`, `src/` and `ui/`. `taste open`
serves from this folder, but a canvas the app starts itself (opened from the
Dock or Finder) runs that copy: after changing the source, rebuild and
reinstall with `bash mac/build.sh --install`. A build from source has no
updater; only release builds update themselves.

## Releasing the Mac app

Bump `version` in `package.json`, commit, then tag and push:
`git tag v0.2.0 && git push origin main v0.2.0`. The release workflow tests,
builds, signs the update and the feed, and publishes the release; every
installed app picks it up within a day. The update key's private half lives
in the maintainer's login keychain (Sparkle account `taste-updates`) and in
the `release` environment's `SPARKLE_ED_PRIVATE_KEY` secret, which only `v*`
tags can read. Never commit it, print it or write it to a file in the repo:
whoever holds it can ship code to every installed copy. Losing it strands
installed copies on their version, so keep the keychain item.

Every release is signed with Taste's own certificate, "Taste Code Signing"
(self-signed, in the login keychain and in the `release` environment as
`TASTE_SIGNING_CERTIFICATE`, a base64 `.p12`, and `TASTE_SIGNING_PASSWORD`).
macOS ties the permissions people give the app (Accessibility, Screen
Recording, folders) to that identity, so they survive every update; an
ad-hoc signature changes with each build and resets them. The release fails
without it. Keep the keychain item: a new certificate resets everyone's
permissions once. With it in the keychain, `bash mac/build.sh --install` signs
with it too.

A Developer ID removes the first-launch warning: add `MACOS_CERTIFICATE`
(a base64 `.p12`), `MACOS_CERTIFICATE_PASSWORD`, and for notarization
`APPLE_NOTARY_KEY` (a base64 `.p8`), `APPLE_NOTARY_KEY_ID` and
`APPLE_NOTARY_ISSUER` to the `release` environment. Without them the app is
signed with Taste's certificate, and updates are still verified by the
update key.

## Git

Commits are authored by the repo owner alone. Never add a co-author trailer, a
"generated with" line or a session link to a commit, a pull request or an
issue.
