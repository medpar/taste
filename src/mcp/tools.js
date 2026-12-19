import fs from 'node:fs';
import * as canvas from '../ops/canvas.js';
import * as review from '../ops/review.js';
import { tokens } from '../ops/tokens.js';

/**
 * The MCP tools. Few on purpose: every tool definition costs tokens in every
 * conversation, and most design work is plain file edits.
 */

const str = (description) => ({ type: 'string', description });
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS = [
  {
    name: 'taste_status',
    description: 'Overview of the design canvas: pages, screens with their file paths, comment counts. Call first.',
    inputSchema: obj({}),
    run: (p) => review.status(p),
  },
  {
    name: 'taste_guide',
    description: 'How the taste/ folder is organised and how to edit designs in it. Read once per session before changing screens.',
    inputSchema: obj({}),
    run: (p) => canvas.guide(p),
  },
  {
    name: 'taste_comments',
    description: 'Review comments from the person, each with the screen file, line and element it is attached to.',
    inputSchema: obj({ status: { type: 'string', enum: ['open', 'addressed', 'closed', 'all'], description: 'Default open.' }, page: str('Only this page.') }),
    run: (p, a) => review.comments(p, a),
  },
  {
    name: 'taste_comment_update',
    description: 'After changing a screen: action "address" with what changed (the person then reviews). "reply" asks or answers without changing status. Never close comments yourself.',
    inputSchema: obj({ ids: { type: 'array', items: { type: 'string' }, description: 'Comment ids, such as ["c12"].' }, action: { type: 'string', enum: ['address', 'reply'] }, text: str('What you changed, or your reply.') }, ['ids', 'action', 'text']),
    run: (p, a) => (a.action === 'address' ? review.address(p, a) : a.ids.map((id) => review.reply(p, { id, text: a.text })).join('\n')),
  },
  {
    name: 'taste_screenshot',
    description: 'Renders a screen (draft or live) and returns the image. Use it to check your work, never as the source of values.',
    inputSchema: obj({ item: str('Item id such as "workspace/01-home.html", or a unique part of it.'), selector: str('Only this element, by CSS selector.'), scale: { type: 'number', description: 'Default 1. Use 0.5 for an overview, 2 to read small text.' } }, ['item']),
    run: async (p, a) => {
      const r = await canvas.shot(p, { ref: a.item, scale: a.scale, selector: a.selector });
      return { text: r.text, images: r.files.filter((f) => f.endsWith('.png')).slice(0, 1) };
    },
  },
  {
    name: 'taste_inspect',
    description: 'Reads a rendered screen as text, cheaper than a screenshot. Without selector: the layer tree (tag.class [layer] WxH :line "text"). With selector: that element\'s exact computed styles and the tokens each value matches. Use it for exact values when porting.',
    inputSchema: obj({ item: str('Item id or a unique part of it.'), selector: str('CSS selector of one element.'), depth: { type: 'number', description: 'Tree depth, default 6.' } }, ['item']),
    run: (p, a) => canvas.inspect(p, { ref: a.item, selector: a.selector, depth: a.depth }),
  },
  {
    name: 'taste_sync',
    description: 'Captures the live screens of the running app again and lists which ones changed. Run after porting a design to the codebase.',
    inputSchema: obj({ page: str('Only this page.') }),
    run: (p, a) => canvas.sync(p, a),
  },
  {
    name: 'taste_fork',
    description: 'Turns a live screen into an editable HTML draft that uses the app\'s own classes. The starting point for redesigning an existing screen.',
    inputSchema: obj({ item: str('Id of a live screen.'), as: str('Name for the draft.') }, ['item']),
    run: (p, a) => canvas.fork(p, { ref: a.item, as: a.as }),
  },
  {
    name: 'taste_tokens',
    description: 'Design tokens. action: list (optionally one group), set (name, value, optional scope such as ".dark"), import (file path or text), export (format css|tailwind|dtcg|design-md|json, write=true saves it), lint (contrast, duplicates, literals, unused).',
    inputSchema: obj(
      { action: { type: 'string', enum: ['list', 'set', 'rm', 'import', 'export', 'lint'] }, name: str('Token name, such as --color-text.'), value: str('New value.'), scope: str('Variant selector.'), group: { type: 'string', enum: ['color', 'type', 'space', 'radius', 'shadow', 'motion', 'other'] }, file: str('File to import.'), text: str('CSS or JSON to import.'), format: str('Export format.'), write: { type: 'boolean' } },
      ['action'],
    ),
    run: (p, a) => tokens(p, a),
  },
  {
    name: 'taste_references',
    description: 'Reference images and sticky notes the person put on the canvas, with file paths. Open the images that sit on the page you are working on.',
    inputSchema: obj({ page: str('Only this page.') }),
    run: (p, a) => canvas.refs(p, a),
  },
  {
    name: 'taste_selection',
    description: 'What the person has selected on the canvas right now: items and, if any, the element.',
    inputSchema: obj({}),
    run: (p) => canvas.selection(p),
  },
];

/** Turns a tool result into MCP content blocks. */
export function toContent(result) {
  if (typeof result === 'string') return [{ type: 'text', text: result }];
  const content = [{ type: 'text', text: result.text }];
  for (const file of result.images || []) content.push({ type: 'image', data: fs.readFileSync(file).toString('base64'), mimeType: 'image/png' });
  return content;
}
