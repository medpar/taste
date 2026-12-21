import * as canvas from '../../ops/canvas.js';
import * as review from '../../ops/review.js';
import { tokens } from '../../ops/tokens.js';
import * as handoff from '../../ops/handoff.js';
import { history } from '../../ops/history.js';
import { keep, variants } from '../../ops/variants.js';
import { ITEM, PAGE, bool, list, num, obj, str, strs } from './shared.js';

const each = (ids, fn) => ids.map(fn).join('\n');

/** The review loop, tokens and live screens: what only Taste has, next to Paper's comment and token tools. */
export const REVIEW = [
  {
    name: 'taste_comments',
    description: 'The person\'s review comments: screen, line, element, attached files (images shown), @mentions. Filters: status (default open), page, item, author, participant, search; sort by page or newest; limit, offset. authors=true lists who wrote.',
    inputSchema: obj({
      status: { type: 'string', enum: ['open', 'addressed', 'closed', 'all'] },
      page: PAGE,
      item: ITEM,
      author: str('Only threads this person started, such as "you".'),
      participant: str('Only threads this person wrote in.'),
      search: str('Text in any message.'),
      sort: { type: 'string', enum: ['page', 'created', 'updated'] },
      limit: num('At most this many.'),
      offset: num('Skip this many.'),
      authors: bool('List the authors instead.'),
    }),
    run: (p, a) => (a.authors ? review.authors(p) : review.comments(p, { ...a, images: true })),
  },
  {
    name: 'taste_wait',
    description: 'Listens for the person: returns the comments they send from the canvas with its Send button, with any note, as soon as they send them (or at once if they sent some while you were busy). Make the changes, mark each comment addressed, then call taste_wait again to keep listening. Returns after timeout seconds if nothing was sent.',
    inputSchema: obj({ timeout: num('Seconds to wait, 10 to 3600. Default 600.') }),
    run: (p, a, { signal } = {}) => handoff.wait(p, { timeout: Math.min(3600, Math.max(10, a.timeout || 600)), mcp: true, signal }),
  },
  {
    name: 'taste_brief',
    description: "A page's brief: what it is for, who uses it and the direction (taste/pages/<page>/brief.md). Read it before designing on a page. With text, writes it, such as a brief drawn from the page's references when the person asks for one.",
    inputSchema: obj({ page: PAGE, text: str('The new brief, in a few short lines of markdown. Empty removes it.') }),
    run: (p, a) => canvas.brief(p, a),
  },
  {
    name: 'taste_variants',
    description: 'Makes variants of a screen to explore several directions side by side: one per label (such as ["Quieter header", "Table first"]) or count copies, in a row below the original. Each starts as a copy; then change each toward its label and check it with taste_screenshot. Leave the original alone: the person keeps one.',
    inputSchema: obj({ item: ITEM, labels: strs('What each variant tries, in a few words.'), count: num('How many, when there are no labels. 1 to 6.') }, ['item']),
    run: (p, a) => variants(p, a),
  },
  {
    name: 'taste_keep_variant',
    description: 'Keeps one variant when the person asks you to: it replaces the original (which stays in taste_history) and every variant of that screen goes to the trash.',
    inputSchema: obj({ item: ITEM }, ['item']),
    run: (p, a) => keep(p, a),
  },
  {
    name: 'taste_history',
    description: 'Earlier versions of a screen, kept each time it changes while the canvas is open, plus the last commit. Without version: the list, newest first, with lines changed since. With version: that version\'s source. With restore: puts it back (the current one is kept as a version).',
    inputSchema: obj({ item: ITEM, version: str('A version from the list, or "head" for the last commit.'), restore: bool('Put this version back.') }, ['item']),
    run: (p, a) => history(p, a),
  },
  {
    name: 'taste_comment',
    description: 'One comment with its whole thread.',
    inputSchema: obj({ id: str('Such as c12.') }, ['id']),
    run: (p, a) => review.thread(p, a),
  },
  {
    name: 'taste_comment_update',
    description: 'After changing a screen: action "address" with what changed (the person then reviews and closes it). "reply" asks or answers without changing status; "reopen" puts an addressed comment back to open. Never close comments yourself.',
    inputSchema: obj({ ids: strs('Comment ids, such as ["c12"].'), action: { type: 'string', enum: ['address', 'reply', 'reopen'] }, text: str('1-3 short bullets, one per line.') }, ['ids', 'action', 'text']),
    run: (p, a) =>
      a.action === 'address' ? review.address(p, a) : a.action === 'reopen' ? review.setStatus(p, { ids: a.ids, status: 'open', text: a.text, by: 'agent' }) : each(a.ids, (id) => review.reply(p, { id, text: a.text })),
  },
  {
    name: 'taste_changes',
    description: 'What the person changed in the designs since a commit (the last one by default): screens, components, tokens and styles added, changed or removed, with a short diff of each. Read it with taste_comments before bringing design edits into the codebase.',
    inputSchema: obj({ since: str('A git revision, such as HEAD~3 or main. Default HEAD.'), item: ITEM }),
    run: (p, a) => review.changes(p, a),
  },
  {
    name: 'taste_tokens',
    description: 'Design tokens. action list (filter by name with * wildcards, groups such as color or space, format css|tailwind|dtcg|json|design-md), import (file or text), export (format, write=true saves it), lint (contrast, duplicates, literals, unused).',
    inputSchema: obj(
      {
        action: { type: 'string', enum: ['list', 'import', 'export', 'lint'] },
        filter: str('Name pattern, such as --color-* or text.'),
        groups: strs('color, type, space, radius, shadow, motion, other.'),
        format: { type: 'string', enum: ['css', 'tailwind', 'dtcg', 'json', 'design-md'] },
        file: str('File to import.'),
        text: str('CSS or JSON to import.'),
        set: str('Token set to import into.'),
        write: bool('Save the export into taste/tokens/export.'),
      },
      ['action'],
    ),
    run: (p, a) => tokens(p, { ...a, format: a.action === 'list' ? a.format || 'text' : a.format }),
  },
  {
    name: 'taste_set_tokens',
    description: 'Creates, changes, renames and deletes tokens in one call. value creates or changes one (var(--other) aliases); scope sets a mode such as ".dark"; newName renames, in the screens and stylesheets of taste/ too; delete removes. Reuse tokens before adding new ones.',
    inputSchema: obj(
      {
        tokens: list(
          obj({ name: str('Such as --color-accent.'), value: { type: ['string', 'number'] }, scope: str('Mode selector, such as .dark.'), type: str('color, dimension, fontFamily, fontWeight, shadow, duration, easing or number. Inferred when left out.'), description: str('What it is for.'), newName: str('Rename to.'), delete: bool('Remove it.'), set: str('Token set, for a new token.') }, ['name']),
        ),
      },
      ['tokens'],
    ),
    run: (p, a) => tokens(p, { action: 'batch', entries: a.tokens }),
  },
  {
    name: 'taste_sync',
    description: 'Captures the live screens of the running app again and lists which ones changed. Run after porting a design to the codebase to check the result.',
    inputSchema: obj({ page: PAGE }),
    run: (p, a) => canvas.sync(p, a),
  },
  {
    name: 'taste_fork',
    description: 'Turns a live screen into an editable HTML draft that uses the app\'s own classes: the starting point for redesigning an existing screen.',
    inputSchema: obj({ item: str('A live screen.'), as: str('Name for the draft.') }, ['item']),
    run: (p, a) => canvas.fork(p, { ref: a.item, as: a.as }),
  },
  {
    name: 'taste_references',
    description: 'Reference images and sticky notes the person put on the canvas, with file paths. Open the images on the page you are working on.',
    inputSchema: obj({ page: PAGE }),
    run: (p, a) => canvas.refs(p, a),
  },
];
