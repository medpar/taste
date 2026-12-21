import fs from 'node:fs';
import path from 'node:path';
import { TasteError, exists, slug, writeFile } from './util.js';

/**
 * Recipes: requests worth keeping, offered when you ask an agent for
 * something. A few come with Taste; a project adds its own as
 * taste/recipes/<name>.md, which the whole team then has:
 *
 *   ---
 *   title: Match the brand
 *   on: screen
 *   ---
 *   Compare the screen with taste/pages/brand/… and fix what differs.
 *
 * `on` says what it needs: `screen`, `element`, `page` or `any` (the default).
 */

const BUILT_IN = [
  { id: 'polish', title: 'Polish it', on: 'screen', prompt: 'Polish this without changing what it says or how it is organised: align what is almost aligned, make spacing and type sizes consistent, fix weak contrast, and use the project tokens instead of literal values.' },
  { id: 'phone', title: 'Phone version', on: 'screen', prompt: 'Make a phone version of this screen, 390 wide, as a new screen next to it. Rethink the layout for a thumb and a narrow column instead of shrinking it. Leave the original as it is.' },
  { id: 'states', title: 'Empty, loading, error', on: 'screen', prompt: 'Add the states this screen is missing as new screens next to it: empty, loading and error. Same layout and components; say what happened and what to do next in plain words. Leave the original as it is.' },
  { id: 'dark', title: 'Check dark theme', on: 'screen', prompt: 'Make this screen work in the dark theme. Replace literal colours with tokens, give the tokens it uses dark values where they are missing, and check contrast in both themes.' },
  { id: 'content', title: 'Realistic content', on: 'any', prompt: 'Replace placeholder text and round numbers with realistic content for this product: varied names and lengths, one very long value, one missing value. Fix whatever the longer content breaks.' },
  { id: 'contrast', title: 'Accessibility pass', on: 'screen', prompt: 'Check this for accessibility and fix what fails: text contrast, target sizes, labels on controls, heading order, focus styles, and meaning carried by colour alone. Keep the look.' },
  { id: 'tokens', title: 'Use the tokens', on: 'any', prompt: 'Replace literal colours, sizes, radii and shadows with the project tokens that match them. Where nothing matches closely, leave the value and tell me.' },
  { id: 'component', title: 'Make a component', on: 'element', prompt: 'Turn this element into a component in taste/kit, use it here and wherever the same thing is drawn by hand on this page, and keep every use looking the same.' },
  { id: 'build', title: 'Build it in the app', on: 'screen', scope: 'code', prompt: 'Build this design in the app: use the real components, routes and styles the codebase already has, not new ones, and match the design exactly. Tell me which files changed and how to open the page.' },
];

const dir = (project) => path.join(project.root, 'recipes');
const ON = new Set(['any', 'screen', 'element', 'page']);

function parse(file, text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  const meta = Object.fromEntries((m?.[1] || '').split('\n').map((l) => /^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map(([, k, v]) => [k, v.trim().replace(/^["']|["']$/g, '')]));
  const id = file.replace(/\.md$/, '');
  const prompt = (m ? m[2] : text).trim();
  return prompt ? { id, title: meta.title || id.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase()), on: ON.has(meta.on) ? meta.on : 'any', ...(meta.scope === 'code' ? { scope: 'code' } : {}), prompt, own: true } : null;
}

/** The project's recipes first, then the built-in ones it did not replace (a file with the same name wins). */
export function listRecipes(project) {
  let own = [];
  try {
    own = fs.readdirSync(dir(project)).filter((f) => f.endsWith('.md')).sort().map((f) => parse(f, fs.readFileSync(path.join(dir(project), f), 'utf8'))).filter(Boolean);
  } catch {}
  return [...own, ...BUILT_IN.filter((r) => !own.some((o) => o.id === r.id))];
}

/** Keeps a request as a recipe of the project. */
export function saveRecipe(project, { title = '', prompt = '', on = 'any', scope } = {}) {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name || !prompt.trim()) throw new TasteError('A recipe needs a title and what to ask.');
  const file = path.join(dir(project), `${slug(name)}.md`);
  if (exists(file)) throw new TasteError(`There is already a recipe called "${name}".`);
  writeFile(file, `---\ntitle: ${name}\non: ${ON.has(on) ? on : 'any'}\n${scope === 'code' ? 'scope: code\n' : ''}---\n${prompt.trim()}\n`);
  return parse(path.basename(file), fs.readFileSync(file, 'utf8'));
}

export function removeRecipe(project, id) {
  const file = path.join(dir(project), `${slug(id)}.md`);
  if (!exists(file)) throw new TasteError(`This project has no recipe "${id}".`);
  fs.rmSync(file);
}
