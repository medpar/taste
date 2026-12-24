import * as canvas from '../../ops/canvas.js';
import * as files from '../../ops/files.js';
import { ITEM, PAGE, bool, list, num, obj, str, strs } from './shared.js';

const ICON = { type: ['string', 'null'], enum: [...files.ICONS, null], description: 'Icon in the page list; null for the default.' };

/** Pages, screens as files, exports, projects and the component kit. */
export const FILES = [
  {
    name: 'taste_create_page',
    description: 'Creates a page (a folder in taste/pages/).',
    inputSchema: obj({ name: str('Its name.'), icon: ICON }, ['name']),
    run: (p, a) => files.createPage(p, a),
  },
  {
    name: 'taste_update_pages',
    description: 'Renames pages and changes their icons.',
    inputSchema: obj({ updates: list(obj({ page: str('Folder name.'), name: str('New name.'), icon: ICON }, ['page'])) }, ['updates']),
    run: (p, a) => files.updatePages(p, a),
  },
  {
    name: 'taste_arrange_pages',
    description: 'Orders the page list. List every page once; put "divider" where a separator goes.',
    inputSchema: obj({ order: strs('Page folder names in order, with "divider" between groups.') }, ['order']),
    run: (p, a) => files.arrangePages(p, a),
  },
  {
    name: 'taste_export',
    description: 'Saves screens, or one element, to ~/Downloads/Taste as png, jpg, webp, svg (an <svg> element) or pdf. combined=true puts several screens in one PDF. Scale "2x", "512w", "512h" or "720p".',
    inputSchema: obj({ items: strs('Screens to export.'), node: str('Only this element (one screen).'), format: { type: 'string', enum: ['png', 'jpg', 'webp', 'svg', 'pdf'] }, scale: str('Default 2x.'), combined: bool('One PDF for all the screens.') }, ['items']),
    run: (p, a) => files.exportItems(p, a),
  },
  {
    name: 'taste_add_live',
    description: 'Adds a live screen: a route of the running app, kept in sync with taste_sync.',
    inputSchema: obj({ page: PAGE, route: str('Path such as /settings, or a full URL.'), source: str('Source name from taste.json; default the first.'), name: str('Title.'), width: num('Viewport width.'), height: num('Viewport height.'), fullPage: bool('Capture the whole page height.') }, ['page', 'route']),
    run: (p, a) => canvas.add(p, { what: 'live', page: a.page, value: a.route, source: a.source, name: a.name, width: a.width, height: a.height, fullPage: a.fullPage }),
  },
  {
    name: 'taste_rename_screen',
    description: 'Renames a screen, note or image (its title and file name).',
    inputSchema: obj({ item: ITEM, name: str('New title.') }, ['item', 'name']),
    run: (p, a) => files.renameScreen(p, a),
  },
  {
    name: 'taste_move_screens',
    description: 'Moves screens, notes or images to another page.',
    inputSchema: obj({ items: strs('Items to move.'), page: PAGE }, ['items', 'page']),
    run: (p, a) => files.moveScreens(p, a),
  },
  {
    name: 'taste_tidy',
    description: 'Closes the gaps between the screens of a page, keeping their rows and order. Call it after adding, removing or moving screens.',
    inputSchema: obj({ page: PAGE, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'Another arrangement: the screens of each row, left to right.' } }, ['page']),
    run: (p, a) => canvas.tidy(p, a),
  },
  {
    name: 'taste_trash',
    description: 'Moves items to the trash (taste/.cache/trash). taste_restore brings them back.',
    inputSchema: obj({ items: strs('Items to trash.') }, ['items']),
    run: (p, a) => files.trash(p, a),
  },
  {
    name: 'taste_restore',
    description: 'Brings back trashed items: the last ones, or those named.',
    inputSchema: obj({ items: strs('Ids, or parts of them; leave out for the last trashed.') }),
    run: (p, a) => files.restore(p, a),
  },
  {
    name: 'taste_note',
    description: 'Adds a sticky note to a page: a question or a direction for the person, in markdown.',
    inputSchema: obj({ page: PAGE, text: str('The note.'), name: str('File name.') }, ['page', 'text']),
    run: (p, a) => files.note(p, a),
  },
  {
    name: 'taste_projects',
    description: 'Taste canvases open on this machine, and the pages of this project.',
    inputSchema: obj({}),
    run: (p) => files.projects(p),
  },
  {
    name: 'taste_open',
    description: 'Shows a screen or page on the open canvas, so the person sees what you are talking about. With node, zooms in on that element and picks it.',
    inputSchema: obj({ item: ITEM, page: PAGE, node: str('An element of item: @line:offset or a CSS selector.') }),
    run: (p, a) => files.focus(p, a),
  },
  {
    name: 'taste_components',
    description: 'The component kit (taste/kit/): without name, every component with its uses and code link; with name, its code, props and the screens that use it.',
    inputSchema: obj({ name: str('Component name, such as Button.') }),
    run: (p, a) => files.components(p, a),
  },
  {
    name: 'taste_component_write',
    description: 'Creates or replaces a kit component: a module with one default-exported React function component, inline styles and tokens. Every screen that uses it renders again. If it mirrors a component in the codebase, link it with taste_component_link.',
    inputSchema: obj({ name: str('PascalCase, such as Button.'), code: str('The module.') }, ['code']),
    run: (p, a) => files.writeKit(p, a),
  },
  {
    name: 'taste_component_link',
    description: 'Links a kit component to the code it mirrors in the codebase, so porting uses the real one. Leave all three out to remove the link.',
    inputSchema: obj({ name: str('Kit component.'), filePath: str('File in the repo, such as src/components/Button.tsx.'), importSource: str('Package or path to import from.'), exportName: str('"default" or the named export.') }, ['name']),
    run: (p, a) => files.link(p, a),
  },
  {
    name: 'taste_update_props',
    description: 'Changes the props of component instances in a JSX screen, or resets them to their defaults. Name the instance by component and line, or by its index among that component\'s instances; with neither, all change.',
    inputSchema: obj(
      { item: ITEM, updates: list(obj({ component: str('Such as Button.'), line: num('Line its tag starts on.'), index: num('Which instance, from 0.'), props: { type: 'object', description: 'Props to set, such as {"label": "Save", "variant": "secondary"}.' }, resetProps: strs('Props to remove, so the default applies.') }, ['component'])) },
      ['item', 'updates'],
    ),
    run: (p, a) => files.props(p, a),
  },
];
