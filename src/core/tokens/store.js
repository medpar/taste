import fs from 'node:fs';
import path from 'node:path';
import { TasteError, exists, mtime, readJSON, slug, writeJSON } from '../util.js';
import { fromStore, groupOf, inferType, merge, parseAny, toStore } from './parse.js';

/** Token sets live in taste/tokens/<set>.tokens.json, one file per set. */
const dir = (project) => path.join(project.root, 'tokens');
const file = (project, set) => path.join(dir(project), `${slug(set)}.tokens.json`);

export function listSets(project) {
  if (!exists(dir(project))) return [];
  return fs
    .readdirSync(dir(project))
    .filter((f) => f.endsWith('.tokens.json'))
    .map((f) => f.slice(0, -'.tokens.json'.length))
    .sort();
}

export const readSet = (project, set) => fromStore(readJSON(file(project, set), {}) || {});

export function writeSet(project, set, tokens) {
  writeJSON(file(project, set), toStore(tokens));
}

/** Every token of every set, each tagged with its set and display group. */
export function allTokens(project) {
  return listSets(project).flatMap((set) => readSet(project, set).map((t) => ({ ...t, set, group: groupOf(t) })));
}

export const tokensVersion = (project) => listSets(project).reduce((v, s) => Math.max(v, mtime(file(project, s))), 0);

function findSet(project, name, wanted) {
  const sets = listSets(project);
  if (wanted) return slug(wanted);
  return sets.find((s) => readSet(project, s).some((t) => t.name === name)) || sets[0] || 'tokens';
}

/** Creates or changes one token. `scope` targets a variant such as a dark theme. */
export function setToken(project, { name, value, set, scope, type, description }) {
  if (!/^--[\w-]+$/.test(name || '')) throw new TasteError(`"${name}" is not a token name. Names look like --color-text.`);
  const target = findSet(project, name, set);
  const tokens = readSet(project, target);
  let t = tokens.find((x) => x.name === name);
  if (!t) {
    if (value == null) throw new TasteError(`${name} does not exist yet; give it a value.`);
    t = { name, type: type || inferType(name, value), value: String(value) };
    tokens.push(t);
  } else if (value != null) {
    if (scope && scope !== (t.scope || ':root')) (t.scopes ??= {})[scope] = String(value);
    else t.value = String(value);
    if (!type && t.type === 'other') t.type = inferType(name, t.value);
  }
  if (type) t.type = type;
  if (description != null) description ? (t.description = description) : delete t.description;
  writeSet(project, target, tokens);
  return { ...t, set: target };
}

export function removeToken(project, name, set) {
  const target = findSet(project, name, set);
  const tokens = readSet(project, target);
  const next = tokens.filter((t) => t.name !== name);
  if (next.length === tokens.length) throw new TasteError(`No token named ${name}.`);
  writeSet(project, target, next);
}

/**
 * Imports tokens from CSS or JSON text into a set.
 * `mode` is "merge" (keep what is there, add and update) or "replace".
 */
export function importTokens(project, text, { set = 'tokens', mode = 'merge', hint = '' } = {}) {
  const incoming = parseAny(text, hint);
  if (!incoming.length) throw new TasteError('No tokens found. Taste reads CSS custom properties (--name: value) and token JSON (W3C DTCG, Tokens Studio, or a list of {name, value}).');
  const before = mode === 'replace' ? [] : readSet(project, set);
  const names = new Set(before.map((t) => t.name));
  const flat = incoming.flatMap((t) => [{ ...t, scopes: undefined }, ...Object.entries(t.scopes || {}).map(([scope, value]) => ({ name: t.name, value, scope }))]);
  const after = merge(before, flat);
  writeSet(project, set, after);
  return { set: slug(set), total: after.length, added: after.filter((t) => !names.has(t.name)).length, updated: incoming.filter((t) => names.has(t.name)).length };
}
