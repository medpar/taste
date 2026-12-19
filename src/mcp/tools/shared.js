/** Schema helpers shared by the tool definitions. */

export const str = (description) => ({ type: 'string', description });
export const num = (description) => ({ type: 'number', description });
export const bool = (description) => ({ type: 'boolean', description });
export const strs = (description) => ({ type: 'array', items: { type: 'string' }, description });
export const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const list = (items, description) => ({ type: 'array', items, description, minItems: 1 });

export const ITEM = str('A screen: its id such as "workspace/01-home.tsx", or a unique part of it.');
export const NODE = str('An element of the screen: "@line:offset" from taste_tree (exact), "@line", or a CSS selector.');
export const NODES = { type: 'array', items: { type: 'string' }, description: 'Elements of the screen: "@line:offset" from taste_tree, "@line", or CSS selectors.', minItems: 1 };
export const PAGE = str('A page, by its folder name such as "workspace".');
