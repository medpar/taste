import * as edit from '../../ops/edit.js';
import * as files from '../../ops/files.js';
import { ITEM, NODE, NODES, PAGE, list, num, obj, str } from './shared.js';

/**
 * Changing screens element by element. Each edit is a plain change of the
 * screen file at the element's tag, so the person sees it on the canvas at
 * once and git shows it as a diff.
 */
export const WRITE = [
  {
    name: 'taste_create_screen',
    description: 'Creates a draft screen (an artboard) on a page. Pass html for an .html draft or jsx for a .tsx draft that can import kit components; either may be left empty and filled with taste_write.',
    inputSchema: obj({ page: PAGE, name: str('Title of the screen.'), width: num('Default: the project viewport.'), height: num('Leave out to follow the content.'), html: str('HTML of the screen.'), jsx: str('JSX of the screen: imports, then one root element.') }, ['page', 'name']),
    run: (p, a) => files.createScreen(p, a),
  },
  {
    name: 'taste_write',
    description: 'Writes new markup into a draft: inside an element (as its last child), before or after it, or in its place. Without node it goes at the screen\'s top level. Use the screen\'s language: HTML in .html, JSX in .tsx. Write one visual group per call.',
    inputSchema: obj({ item: ITEM, node: NODE, where: { type: 'string', enum: ['inside', 'before', 'after', 'replace'], description: 'Default inside.' }, code: str('The markup.') }, ['item', 'code']),
    run: (p, a) => edit.write(p, a),
  },
  {
    name: 'taste_update_styles',
    description: 'Sets inline styles on elements of a draft, several groups per call. CSS names (font-size or fontSize), values as CSS ("16px", "var(--space-4)"); null removes a property.',
    inputSchema: obj({ item: ITEM, updates: list(obj({ nodes: { type: 'array', items: { type: 'string' } }, styles: { type: 'object', additionalProperties: { type: ['string', 'number', 'null'] } } }, ['nodes', 'styles']), 'Each: elements and the styles to set on all of them.') }, ['item', 'updates']),
    run: (p, a) => edit.updateStyles(p, a),
  },
  {
    name: 'taste_set_text',
    description: 'Replaces the text of elements. Pass html instead of text to write rich text (spans, links, <br>).',
    inputSchema: obj({ item: ITEM, updates: list(obj({ nodes: { type: 'array', items: { type: 'string' } }, text: str('Plain text.'), html: str('Markup, for mixed formatting.') }, ['nodes']), 'Each: elements and their new text.') }, ['item', 'updates']),
    run: (p, a) => edit.setText(p, a),
  },
  {
    name: 'taste_set_attributes',
    description: 'Sets or removes attributes of elements: href, src, alt, id, aria-*, data-*. null removes one.',
    inputSchema: obj({ item: ITEM, nodes: NODES, attrs: { type: 'object', additionalProperties: { type: ['string', 'null'] } } }, ['item', 'nodes', 'attrs']),
    run: (p, a) => edit.setAttributes(p, a),
  },
  {
    name: 'taste_rename',
    description: 'Renames layers (layer-name in JSX, data-layer in HTML). Comments and the layer list quote these names.',
    inputSchema: obj({ item: ITEM, updates: list(obj({ node: str('An element.'), name: str('Its new layer name; empty removes it.') }, ['node', 'name'])) }, ['item', 'updates']),
    run: (p, a) => edit.rename(p, a),
  },
  {
    name: 'taste_delete',
    description: 'Deletes elements from a draft.',
    inputSchema: obj({ item: ITEM, nodes: NODES }, ['item', 'nodes']),
    run: (p, a) => edit.remove(p, a),
  },
  {
    name: 'taste_duplicate',
    description: 'Copies elements, each right after itself, and returns the copies\' @line:offset. Faster than writing repeated rows again.',
    inputSchema: obj({ item: ITEM, nodes: NODES }, ['item', 'nodes']),
    run: (p, a) => edit.duplicate(p, a),
  },
  {
    name: 'taste_move',
    description: 'Moves elements before or after another element, or into it as its last children. They keep their markup.',
    inputSchema: obj({ item: ITEM, nodes: NODES, before: NODE, after: NODE, into: NODE }, ['item', 'nodes']),
    run: (p, a) => edit.move(p, a),
  },
  {
    name: 'taste_finish',
    description: 'Call when you are done changing screens: clears the "agent working" mark the person sees on them.',
    inputSchema: obj({ items: { type: 'array', items: { type: 'string' }, description: 'Screens; leave out for all.' } }),
    run: async (p, a) => {
      await edit.working(p, a.items || [], false);
      return 'Done. The person sees the screens as finished.';
    },
  },
];
