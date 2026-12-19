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
    page.json                {"title": "Workspace", "order": 1}
    layout.json              where each item sits (written by the canvas)
    01-home.html             a draft screen
    02-list.tsx              a draft screen as a React component
    03-settings.live.json    a live screen, rendered from the running app
    direction.note.md        a sticky note
    reference.png            a reference image (png, jpg, webp, gif, svg, avif)
  kit/                       components shared by JSX screens
  tokens/<set>.tokens.json   design tokens, one file per set
  comments/c12.json          one review comment per file
  styles/*.css               CSS used by drafts: your own, and CSS captured by `taste fork`
  .cache/                    thumbnails, sync state, trash (ignored by git)
```

An item's id is `<page>/<file>`, for example `workspace/01-home.html`.
Items are ordered by file name, so a numeric prefix sets the order.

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
| `sources` | Apps that live screens come from. `start` is run (in `cwd`, relative to `taste/`) the first time a screen needs the app and it is not answering. |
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
`from=` records the live screen a fork came from. In JSX the same comment is
written `{/* taste width=390 */}` or `// taste width=390`.

Give a group a readable name with `data-layer="Row"` (or `layer-name` in
JSX); comments quote it.

## Live screens

```json
{ "source": "app", "path": "/settings?tab=billing", "width": 1440, "height": 900, "fullPage": true, "wait": 400, "title": "Billing" }
```

`url` may replace `source` and `path` for a page outside the project's
sources. `wait` is the settle time in milliseconds before a capture.

## layout.json

```json
{ "01-home.html": { "x": 0, "y": 0, "w": 1440, "h": 900 }, "direction.note.md": { "x": 1560, "y": 0, "w": 260, "h": 200, "color": "yellow" } }
```

An item without an entry is placed after the last one. A draft's height
follows its content. `mw` remembers the width last read from the file's meta
comment, so a resize made on the canvas is kept. `z` is the stacking order set
with Bring to front and Send to back; it is left out when it is 0.

## Edits made on the canvas

A person can change the text, the inline style and the classes of an element
in an HTML draft, and the text and classes in a JSX draft. The canvas writes
the change into the screen file at the element's opening tag and nothing
else: text replaces the element's own text, a style becomes part of its
`style="..."` attribute, and classes replace `class` (or a literal
`className`). Elements whose content mixes text and other elements, and
classes computed in code, are left to an agent.

The canvas can also change the tree of a draft: delete an element, duplicate
it, move it before or after a sibling, and insert a rectangle
(`<div data-layer="Rectangle" style="...">`), a line of text
(`<p data-layer="Text">`) or pasted markup. Each is a plain edit of the file at
the element's tag; nothing about it is stored anywhere else. `data-layer`
names an element in the layer list, and an agent may keep, rename or drop it.

Deleted items and pages are moved to `.cache/trash/<time>/`, so an undo on the
canvas can bring them back.

## Comments

```json
{
  "id": "c12", "n": 12, "status": "open",
  "item": "workspace/01-home.tsx",
  "anchor": { "selector": "#root > div > button", "tag": "button", "text": "New evaluation", "line": 7, "layer": "Label", "component": "Button", "classes": "btn primary", "rect": [1285, 112, 93, 20] },
  "body": "Make it quieter",
  "author": "you", "created": "2026-12-19T14:13:49.959Z", "updated": "2026-12-19T14:13:49.959Z",
  "thread": [{ "by": "agent", "text": "Ghost style now", "at": "2026-12-19T15:00:00.000Z" }]
}
```

`status` moves `open` → `addressed` (set by the agent, with a note in the
thread) → `closed` (set by the person in review), or back to `open` with a
note. A comment on the screen as a whole has `anchor.point` instead of an
element. `line` is the line of the element in the screen file; it is looked up
again from the anchor each time, so it follows edits.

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
