import path from 'node:path';
import { exists } from './util.js';

/** The text Taste hands to agents: the guide written into a project, and the prompt a person copies. */

export const NOTES_HEADING = '## Project notes';

export function projectGuide(project) {
  const alias = Object.keys(project.config.jsx?.alias || {});
  const kitImport = alias.length ? alias.map((a) => `\`${a}Name\``).join(' or ') : '`@kit/Name`';
  const design = exists(path.join(project.root, 'DESIGN.md'))
    ? '| `DESIGN.md` | The design-system rules. Read it before designing anything. |'
    : '| `DESIGN.md` | Not written yet. `taste tokens export --format design-md --write` creates it from the tokens. |';
  const sources = Object.entries(project.config.sources || {});
  const sourceLines = sources.length ? sources.map(([name, s]) => `- \`${name}\`: ${s.url}${s.start ? ` (started with \`${s.start}\`)` : ''}`).join('\n') : '- None yet. Add one to `taste.json` under `sources` to show screens of the running app.';
  return `# The Taste canvas of ${project.name}

This folder is the project's design canvas. A person looks at it in the Taste
app and leaves comments; you change the files. Everything is a small text
file, so read and edit it with your normal file tools. Use the \`taste\`
command (or the Taste MCP tools, which do the same) only for what files
cannot do.

## What is in here

| Path | What it is |
| --- | --- |
| \`pages/<page>/NN-name.html\` | A draft screen: an HTML fragment that uses the project's own CSS classes. |
| \`pages/<page>/NN-name.tsx\` | A draft screen as a React component. A default export, or imports followed by one JSX root. |
| \`pages/<page>/name.live.json\` | A live screen: \`{"source": "app", "path": "/route"}\`, rendered from the running app. |
| \`pages/<page>/name.note.md\` | A sticky note from the person. Direction, not decoration. |
| \`pages/<page>/*.png\` (jpg, webp) | A reference image the person pasted. Look at it when it sits near your screen. |
| \`pages/<page>/layout.json\` | Positions on the canvas. The canvas owns it: do not edit it, run \`taste tidy <page>\`. |
| \`kit/\` | Shared components for JSX screens. Import them as ${kitImport}. |
| \`tokens/*.tokens.json\` | Design tokens. Change them with \`taste tokens set\`, not by hand. |
| \`comments/cN.json\` | Review comments, one file each. Files attached to them are in \`comments/files/\`. |
| \`styles/*.css\` | CSS captured from the app. Generated and large: never open it. |
${design}

## The loop

1. \`taste comments\` lists the open comments. Each gives the screen file, the
   line, and the element it is attached to. A \`file:\` line is something the
   person attached (a screenshot, a spec): open it. An \`@Name →\` line says
   what a mention in the text points at.
2. Read the screen. \`taste tool tree '{"items":["<item>"]}'\` prints its layer
   tree; every element of the file carries an \`@line:offset\` that names it
   for the node tools. Elements without one are drawn by a kit component.
3. Make the change: in the file with your own tools, or with the node tools,
   which find the element in the render and change only its tag
   (\`taste_update_styles\`, \`taste_set_text\`, \`taste_write\`,
   \`taste_move\`, \`taste_duplicate\`, \`taste_delete\`). Write one
   visual group at a time.
4. \`taste shot <item>\` writes a PNG. Open it and check your work before
   moving on. \`taste shot <item> --selector "@12:340"\` shoots one element, and
   \`taste_styles\` gives an element's computed styles with the tokens its
   values match.
5. \`taste address <id> "- what changed"\` marks the comment for review.
   The person reads your reply in a small card, so keep it to 1 to 3 short
   bullets, one per line, a few plain words each, about what they will see:
   no preamble, no recap of the comment, no file or token names unless they
   ask. Example: "- Pages sit in a narrower column" and "- Removed the
   descriptions under titles", on two lines.
   Never close a comment yourself. The person closes it in review, or reopens
   it with a note that you will find in \`taste comments\`.
6. Added, removed or moved screens? Run \`taste tidy <page>\` (or call
   \`taste_tidy\`) on every page you touched, before you say you are done.
7. Listen for more: run \`taste wait\` in the background (or call
   \`taste_wait\`). It returns as soon as the person presses Send on the
   canvas, with the comments they sent and any note. Address them the same
   way, then wait again. While you wait, the canvas shows that you are
   listening.

## Briefs, variations and history

- A page may have a brief, taste/pages/<page>/brief.md: who uses the page,
  for what, and the direction. Read it (\`taste brief <page>\`) before you
  design on a page, and keep to it. Asked to write one, draw it from the
  page's references and notes (\`taste refs <page>\`).

- When the person asks for variations ("try these directions, one in each
  copy below"), the copies already exist: files such as \`01-home.v2.html\`
  whose first line says \`variant-of="01-home.html" label="..."\`. Change each
  copy toward its label and leave the original alone. To make some yourself:
  \`taste variant <item> "label" ...\`. The person keeps one; do not keep one
  yourself unless they ask (\`taste keep <variant>\`).
- \`taste history <item>\` lists earlier versions of a screen, kept each time
  it changes while the canvas is open. \`taste history <item> <version>\`
  prints one, for "go back to how it was".

## Rules

- Every colour, size, radius, shadow and duration comes from a token:
  \`var(--name)\`. \`taste tokens\` lists them and \`taste tokens lint\` finds
  literals and contrast problems.
- A new screen is a new file in a page folder; it appears on the canvas by
  itself. Its first line may set its size and name:
  \`<!-- taste width=390 title="Home, mobile" -->\` (\`// taste width=390\`
  after the imports of a JSX screen).
- Keep every page in order. Whenever you add, remove, rename by hand or
  rearrange screens, finish with \`taste tidy <page>\`: it closes the gaps
  between columns and rows and keeps the rows as they are. To arrange a page
  yourself, give \`taste_tidy\` its \`rows\` (one flow, or one kind of
  screen, per row, in the order a person would read them). Never leave
  screens scattered, overlapping or with holes where others were.
- The person may edit on the canvas: text, styles, and the tree itself
  (delete, duplicate, reorder, draw a rectangle or a line of text). Those
  edits are written into the screen file as plain markup (an inline \`style\`,
  a \`class\`, a \`data-layer\` or \`layer-name\`), so read the file again
  before you change it, and turn inline values into tokens or classes when
  you touch that element. Keep \`data-locked\` (the person locked that
  element) and \`data-shader\` with its \`data-colors\`, \`data-speed\`,
  \`data-scale\` and \`data-amount\` (a shader fill Taste draws), and
  leave screens and pages marked \`locked\` alone unless the person asks.
- The person clicks through screens in the preview as in a browser, so make
  them work like the site: link screens with real links to their files
  (\`<a href="02-detail.html">\`), name buttons and nav items after the
  screen they open (or add \`data-goto="02-detail.html"\`), mark the chosen
  tab or nav item with \`aria-selected\`, \`aria-current\` or an \`active\`
  class, and use \`<details>\`, \`<dialog>\` with \`data-open="#id"\`, and
  forms for the rest. The preview outlines buttons that lead nowhere and
  counts script errors and broken images: leave neither.
- A change to a kit component changes every screen that uses it. Change one
  instance with its props (\`taste_update_props\`), the component itself with
  \`taste_component_write\`. When a kit component mirrors one in the
  codebase, link it with \`taste_component_link\` (file and export) as you
  write it: the link, not a comment, is what the canvas and later ports read.
- Start from the real thing. \`taste fork <live item>\` turns a running screen
  into a draft you can edit, with the app's own class names.
- \`taste refs\` lists the reference images and notes of a page with their
  paths. Read the ones next to the screen you are working on.
- Bringing a design back to the codebase: \`taste changes\` lists what the
  person changed in the designs since the last commit, with a diff of each
  screen, and \`taste comments\` what they asked for in words. Read exact
  values with \`taste_code\` and \`taste_styles\` (never from a
  screenshot), port the change using the codebase's components and classes
  (a kit component may be linked to its source with
  \`taste_component_link\`), then run \`taste sync\` so the live screens on
  the canvas show the result. Commit the designs with the code they match,
  so the next \`taste changes\` starts from there.

## Live sources

${sourceLines}

## Commands

\`\`\`
taste status                      pages, screens, comment counts
taste comments [--status all]     the comment digest
taste changes [--since ref]       design edits since a commit, with diffs
taste address <id> "- note"       mark a comment as done: 1 to 3 short bullets
taste wait                        listen: returns the comments the person sends
taste reply <id> "text"           ask or answer without changing the status
taste comment <item> "text"       leave a question for the person on a screen
taste shot <item|page>            screenshot to a PNG, prints the path
taste inspect <item> [selector]   layer tree, or computed styles and matching tokens
taste export <item|page>          PNG or PDF (--format pdf) for people, in ~/Downloads/Taste
taste sync [page]                 capture live screens again, list what changed
taste fork <live item>            make an editable draft from a live screen
taste add page|live|note ...      create a page, a live screen or a note
taste tokens [set|import|export|lint]
taste refs [page]                 reference images and notes
taste tidy [page]                 close the gaps between screens, row by row
taste selection                   what the person has selected right now
taste tools [name]                every MCP tool, or one tool's arguments
taste tool <name> '{json}'        run any MCP tool from the shell
\`\`\`

${NOTES_HEADING}

What is particular to this project goes here. This section is kept when the
guide is written again.
`;
}

export function agentPrompt(project) {
  return `Read taste/AGENTS.md, then run \`taste comments\` and address every open comment on the ${project.name} canvas. Check each change with \`taste shot\` before you mark it with \`taste address <id> "- what changed"\`, in 1 to 3 short bullets. Then run \`taste wait\` in the background: it returns the next comments I send from the canvas. Address those the same way and wait again.`;
}

export const ROOT_POINTER = `
## Design canvas (Taste)

UI designs, review comments and design tokens live in \`taste/\`. Read
\`taste/AGENTS.md\` before any design work, and run \`taste comments\` to see
what the reviewer asked for.
`;
