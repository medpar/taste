import * as canvas from '../../ops/canvas.js';
import * as nodes from '../../ops/nodes.js';
import * as review from '../../ops/review.js';
import { toSelector } from '../../core/query.js';
import { ITEM, NODE, NODES, PAGE, bool, list, num, obj, str, strs } from './shared.js';

/** Reading the canvas: the overview, screens as trees, elements, styles, code, images and fonts. */
export const READ = [
  {
    name: 'taste_status',
    description: 'Overview of the canvas: pages, screens with their files and sizes, comment counts, tokens. Call first.',
    inputSchema: obj({}),
    run: (p) => review.status(p),
  },
  {
    name: 'taste_guide',
    description: 'How the taste/ folder works and how to edit designs in it: read once per session before changing screens.',
    inputSchema: obj({}),
    run: (p) => canvas.guide(p),
  },
  {
    name: 'taste_selection',
    description: 'What the person has selected on the canvas now: screens and, if any, the element with its @line:offset.',
    inputSchema: obj({}),
    run: (p) => canvas.selection(p),
  },
  {
    name: 'taste_tree',
    description: 'The layer tree of screens as text, cheaper than a screenshot: tag.class [layer] WxH @line:offset "text". The @line:offset names an element for every other node tool.',
    inputSchema: obj({ items: strs('Screens, by id or a unique part of it.'), node: str('Only the tree under this element.'), depth: num('Levels, default 6, at most 12.') }, ['items']),
    run: (p, a) => nodes.tree(p, a),
  },
  {
    name: 'taste_children',
    description: 'The direct children of elements (or of the screen when nodes is left out), with size and position in their parent.',
    inputSchema: obj({ item: ITEM, nodes: NODES }, ['item']),
    run: (p, a) => nodes.children(p, a),
  },
  {
    name: 'taste_node_info',
    description: 'Size, position, parent, children, text, inline style and file line of elements. all=true returns every match of a selector.',
    inputSchema: obj({ item: ITEM, nodes: NODES, all: bool('Every element a selector matches, not only the first.') }, ['item', 'nodes']),
    run: (p, a) => nodes.info(p, a),
  },
  {
    name: 'taste_styles',
    description: 'The exact computed styles of elements and the design token each value matches. Use these values when porting, never values read off a screenshot.',
    inputSchema: obj({ item: ITEM, nodes: NODES }, ['item', 'nodes']),
    run: (p, a) => nodes.styles(p, a),
  },
  {
    name: 'taste_find',
    description: 'Finds elements by text and computed style across screens: one screen, one page, or every draft. Filters are ANDed; * is a wildcard; a token name matches the value it resolves to. Example: {styleName: "color", styleValue: "--color-accent"}.',
    inputSchema: obj(
      {
        item: ITEM,
        page: PAGE,
        within: str('Only inside this element of item.'),
        textValue: str('Text of the element, such as "Sign in" or "Total*".'),
        filters: list(obj({ styleName: str('CSS property, such as color, font-*, or *.'), styleValue: str('Value, token or pattern; leave out for any value.') }), 'Style filters, all of which must match.'),
        live: bool('Search live screens too. Slower: each one renders the app.'),
      },
      [],
    ),
    run: (p, a) => nodes.find(p, a),
  },
  {
    name: 'taste_code',
    description: 'An element\'s markup straight from the screen file (format "source"), or a React component made from it for the codebase (format "jsx"). Without node: the whole screen.',
    inputSchema: obj({ item: ITEM, node: NODE, format: { type: 'string', enum: ['source', 'jsx'], description: 'Default source.' } }, ['item']),
    run: (p, a) => nodes.code(p, a),
  },
  {
    name: 'taste_screenshot',
    description: 'Renders a screen (draft or live), or one element of it, and returns the image. Use it to check your work, never as the source of values.',
    inputSchema: obj({ item: ITEM, node: NODE, scale: num('Default 1. 0.5 for an overview, 2 to read small text.') }, ['item']),
    run: async (p, a) => {
      const r = await canvas.shot(p, { ref: a.item, scale: a.scale, selector: a.node ? toSelector(a.node) : undefined });
      return { text: r.text, images: r.files.filter((f) => f.endsWith('.png')).slice(0, 1) };
    },
  },
  {
    name: 'taste_image',
    description: 'The image an element shows (an <img>, an SVG or a background image), or an image item on the canvas, with its file.',
    inputSchema: obj({ item: str('A screen or an image item.'), node: NODE }, ['item']),
    run: (p, a) => nodes.image(p, a),
  },
  {
    name: 'taste_fonts',
    description: 'Fonts a screen uses, their weights and whether each one loads, and whether named families are available. Call before choosing type.',
    inputSchema: obj({ item: ITEM, families: strs('Families to check, such as ["Geist", "Inter"].') }),
    run: (p, a) => nodes.fonts(p, a),
  },
];
