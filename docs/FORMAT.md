# The `taste/` folder

A project keeps its canvas in a `taste/` folder at its root and commits it.
Everything in it is a small text file or an image. This document is the
contract: Taste keeps reading every shape described here.

```
taste/
  taste.json                 project settings
  AGENTS.md                  the guide for coding agents (generated, with a kept "Project notes" section)
  DESIGN.md                  the design system in prose, with tokens in the front matter (optional)
  pages/<page>/              one folder per page of the canvas
    page.json                {"title": "Workspace", "order": 1, "icon": "design", "divider": true}
    layout.json              where each item sits (written by the canvas)
    brief.md                 who the page is for and the direction (optional)
    01-home.html             a draft screen
    01-home.v2.html          a variation of it (variant-of= in its first line)
    02-list.tsx              a draft screen as a React component
    03-settings.live.json    a live screen, rendered from the running app
    direction.note.md        a sticky note
    reference.png            a reference image (png, jpg, webp, gif, svg, avif)
  recipes/<name>.md          requests worth keeping, for asking an agent (optional)
  kit/                       components shared by JSX screens
    links.json               where each component lives in the codebase (optional)
  tokens/<set>.tokens.json   design tokens, one file per set
  comments/c12.json          one review comment per file
  styles/*.css               CSS used by drafts: your own, and CSS captured by `taste fork`
  .cache/                    thumbnails, sync state, history, trash, tasks (ignored by git)
```

An item's id is `<page>/<file>`, for example `workspace/01-home.html`.
Items are ordered by file name, so a numeric prefix sets the order.

## page.json

| Key | Meaning |
| --- | --- |
| `title` | The page's name. The folder name is used when it is missing. |
| `order` | Its place in the page list, from 1. |
| `icon` | An icon in the page list in place of the default one: `arrow`, `padlock`, `check`, `cross`, `info`, `question`, `design`, `vector`, `images`, `table`, `presentation`, `blueprint`, `swatches`, `bar-chart`, `line-chart`, `pie-chart` or `paper`. |
| `divider` | `true` draws a separator above the page, grouping the pages below it. |

All four are optional.

## taste.json

```json
{
  "name": "Tidewater",
  "viewport": { "width": 1440, "height": 900 },
  "sources": {
    "app": { "url": "http://localhost:3000", "start": "npm run dev", "cwd": ".." }
  },
  "styles": ["styles/base.css", "../app/globals.css"],
  "head": "<link rel=\"stylesheet\" href=\"https://example.com/font.css\">",
  "public": ["../public"],
  "jsx": { "alias": { "@kit/": "kit/" }, "tsconfig": "../tsconfig.json", "css": true }
}
```

| Key | Meaning |
| --- | --- |
| `viewport` | Size of a new artboard. |
| `sources` | Apps that live screens come from. `start` is run (in `cwd`, relative to `taste/`) the first time a screen needs the app and it is not answering. `auto` says whether its screens are kept current while a canvas is open: `true` unless the app runs on this computer. `hide` is a CSS selector, or a list of them, for what its screens should not show, such as a cookie notice. |
| `styles` | Stylesheets every draft loads, relative to `taste/`. The tokens are always loaded after them. |
| `head` | Extra HTML for the `<head>` of every draft. |
| `public` | Folders that site-absolute URLs in a draft (`/logo.svg`) resolve against. |
| `jsx.alias` | Import prefixes for JSX screens, relative to `taste/`. |

## Draft screens

An `.html` draft is a fragment (it is wrapped with the project's styles and
tokens) or a whole document (it is served as it is). A `.jsx` or `.tsx` draft
is a module with a default export, or imports followed by one JSX root.

The first line may be a meta comment:

```html
<!-- taste width=390 height=844 title="Home, mobile" styles=app html='class="dark"' body='class="p-root"' -->
```

`styles=a,b` replaces the project list with `styles/a.css` and `styles/b.css`.
A draft made by `taste fork` names the CSS captured from its source:
`styles/<source>.css`, or `styles/<source>-2.css` and so on when a route
ships different CSS, so a later fork never changes how an earlier draft looks.
`from=` records the live screen a fork came from. In JSX the same comment is
written `{/* taste width=390 */}` or `// taste width=390`.

A page may have a `brief.md`: a few lines of markdown on who uses the page,
for what, and the direction. It is not an item on the canvas; the left panel
shows it, and agents read it before designing on the page.

A variation of a screen is a file beside it, `01-home.v2.html` by
convention, with `variant-of="01-home.html"` (the original's file name, in
the same page) and `label="Quieter header"` (what it tries, shown as its
name). Keeping one writes it over the original without those two keys.

Give a group a readable name with `data-layer="Row"` (or `layer-name` in
JSX); comments quote it.

## Live screens

```json
{ "source": "app", "path": "/settings?tab=billing", "width": 1440, "height": 900, "fullPage": true, "wait": 400, "title": "Billing" }
```

`url` may replace `source` and `path` for a page outside the project's
sources. `wait` is the settle time in milliseconds before a capture.

The addresses of the apps you signed in to for these screens are in
`~/.taste/signins.json`; the sessions themselves stay in Taste's own Chrome
profile, `~/.taste/chrome`.

## layout.json

```json
{ "01-home.html": { "x": 0, "y": 0, "w": 1440, "h": 900 }, "direction.note.md": { "x": 1560, "y": 0, "w": 260, "h": 200, "color": "yellow" } }
```

An item without an entry is placed at the end of the last row. The canvas and
`taste tidy` write this file; do not edit it by hand. A draft's height
follows its content, and a screen that grows pushes the rows under it down.
`mw` remembers the width last read from the file's meta
comment, so a resize made on the canvas is kept. `z` is the stacking order set
with Bring to front and Send to back; it is left out when it is 0.
`"locked": true` keeps an item from being moved, resized, deleted or edited on
the canvas, and `"locked": true` in a page's `page.json` does the same for
every item on the page. Agents may still change locked items.

## Edits made on the canvas

A person (on the canvas) or an agent (with the node tools) can change the
text, the inline style, the classes and other attributes of an element of a
draft. The change is written into the screen file at the element's opening
tag and nothing else: text replaces the element's own text, a style becomes
part of its `style="..."` attribute in HTML or of its literal
`style={{ ... }}` object in JSX (entries computed in code are kept as they
are), and classes replace `class` (or a literal `className`). Elements whose
content mixes text and other elements, and classes computed in code, are
left to an agent's own edit of the file.

Agents name elements by `@line:offset`, the place where the opening tag
starts in the file, which `taste_tree` prints for each element. Taste reads
it from a `data-tl` attribute it adds to every element when it serves a
screen; the attribute is never written to the file.

The canvas can also change the tree of a draft: delete an element, duplicate
it, move it before or after a sibling, and insert a rectangle
(`<div data-layer="Rectangle" style="...">`), a line of text
(`<p data-layer="Text">`) or pasted markup. Each is a plain edit of the file at
the element's tag; nothing about it is stored anywhere else. `data-layer`
names an element in the layer list, and an agent may keep, rename or drop it.
Grouping wraps elements in `<div data-layer="Frame">` (absolute ones in a
frame placed around them, with their left and top made relative to it), and
ungrouping puts the children back in its place.

## Links and interactions in the preview

The preview (`/play`) makes screens behave like the site they show. Write
them the way the real site would work, and they can be clicked through:

- Link screens with plain links to their files: `<a href="02-detail.html">`,
  or `../site/01-pricing.html` for a screen on another page.
- A link or button with no destination of its own (`href="#"`, a `<button>`)
  opens the screen whose title or file name it carries, so a nav item
  "Settings" opens the *Settings* screen. `data-goto="02-detail.html"` (or a
  screen's title) names the screen outright, and `data-back` goes back.
- Rows of tabs, nav items or segments mark the chosen one with a class
  (`active`, `is-selected`, `current`…) or `aria-selected`, `aria-current`
  or `aria-pressed`; a click moves the mark, and `aria-controls` shows the
  matching panel. `role="switch"` with `aria-checked`, `aria-pressed` and
  `aria-expanded` flip.
- `data-open="#id"`, `data-toggle="#id"` and `data-close` show and hide
  another element (a `<dialog>` opens as a modal). `<details>`, `<dialog>`,
  `popovertarget` and forms need nothing more.
- A screen with its own code keeps it: Taste only acts on a click the page's
  own code did nothing with.

Two attributes are the person's settings, not markup to tidy away:

- `data-locked` keeps the canvas from picking the element (and what is inside
  it) with a click; it can still be picked in the layer list.
- `data-shader="mesh-gradient"` draws a shader behind the element's content,
  with `data-colors` (up to six hex colours, comma-separated), `data-speed`
  (0 is still), `data-scale` and `data-amount` (0 to 1). The shaders are
  `mesh-gradient`, `grain-gradient`, `aurora`, `waves`, `swirl`, `dot-grid`
  and `dithering`. Taste draws them in its frames with WebGL; when the design
  is ported to the codebase, the shader becomes a canvas or a CSS gradient
  there.

Deleted items and pages are moved to `.cache/trash/<time>/`, so an undo on the
canvas can bring them back. Earlier versions of each screen are kept in
`.cache/history/<page>/<file>/<time>.<ext>`, one per burst of edits, the last
50 of each.

## recipes/

One Markdown file per recipe: a request you can reuse when you ask an agent
for something on the canvas.

```md
---
title: Match the brand
on: screen
scope: designs
---
Compare the screen with the brand page and fix what differs.
```

| Key | Meaning |
| --- | --- |
| `title` | Its name. The file name is used when it is missing. |
| `on` | What it needs: `screen`, `element`, `page` or `any`. `any` when missing. |
| `scope` | `code` when the agent may change the app too. Designs only when missing. |

The text below is the request. A file with the name of a built-in recipe
(`polish`, `phone`, `states`, `dark`, `content`, `contrast`, `tokens`,
`component`, `build`) replaces it.

## kit/links.json

```json
{ "Button": { "filePath": "src/components/ui/button.tsx", "exportName": "Button" } }
```

Links a kit component to the component it mirrors in the codebase, so an
agent porting a design uses the real one. `importSource` (a package or an
import path) may replace or go with `filePath`; `exportName` is `default` for
a default export.

## Comments

```json
{
  "id": "c12", "n": 12, "status": "open",
  "item": "workspace/01-home.tsx",
  "anchor": { "selector": "#root > div > button", "tag": "button", "text": "New evaluation", "line": 7, "layer": "Label", "component": "Button", "classes": "btn primary", "rect": [1285, 112, 93, 20] },
  "body": "Make it quieter, like @Berth settings",
  "files": [{ "path": "comments/files/shot-mxx560bub5e4.png", "name": "shot.png", "type": "image/png", "size": 51234 }],
  "refs": [{ "kind": "screen", "label": "Berth settings", "id": "app/02-berth-settings.html" }],
  "author": "you", "created": "2026-12-19T14:13:49.959Z", "updated": "2026-12-19T14:13:49.959Z",
  "thread": [{ "by": "agent", "text": "Ghost style now", "at": "2026-12-19T15:00:00.000Z" }]
}
```

`files`, `refs` and `edited` (when its writer last rewrote it) are optional,
on the comment and on each reply. A file is
in `taste/comments/files/`, `path` relative to `taste/`; a comment with a file
may have an empty `body`. Files of a comment go with it when it is deleted;
files pasted into a box that was never sent go after a day. A ref is what an
`@label` in the text points at, by `kind`: `screen` and `reference` (`id` is
the item), `page` (`id` is its slug), `element` (`item`, and an `anchor` like
a comment's), `component` (`id` is its name, `file` in `taste/kit/`), `token`
(`id` is the custom property) or `canvas` (`id` is another design's folder).

`status` moves `open` → `addressed` (set by the agent, with a note in the
thread) → `closed` (set by the person in review), or back to `open` with a
note. A comment on the screen as a whole has `anchor.point` instead of an
element. `line` is the line of the element in the screen file; it is looked up
again from the anchor each time, so it follows edits.

`author` and each reply's `by` are `you` or `agent` for work on this
computer. In a shared project they hold the name a person typed when they
opened the link, such as `"Ana Ruiz"`. Read any other value as a person.

Sharing writes nothing else into the project: which relay a project is shared
through, and its links, live in `~/.taste/shares.json` on the owner's
computer. When a screen changed both here and in the cloud copy, this copy
wins and the cloud's is kept in the screen's history under `.cache/`.

## Tokens

```json
{
  "$taste": 1,
  "color": {
    "color-text": { "$type": "color", "$value": "#1a1c1f", "$description": "Body text", "$extensions": { "taste": { "scopes": { ".dark": "#ececee" } } } }
  },
  "dimension": { "radius-md": { "$value": "6px" } }
}
```

DTCG-shaped: one group per type, each key the CSS custom property without its
leading dashes. `scopes` holds the value under another selector, such as a
dark theme. `taste tokens import` reads CSS custom properties, DTCG, Tokens
Studio, a flat map and a list of `{name, value}`; `taste tokens export` writes
CSS, Tailwind v4 `@theme`, DTCG, `DESIGN.md` and flat JSON.
