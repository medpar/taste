import { api } from '../../api.js';
import { attempt, toast } from '../../dom.js';
import { record } from '../../history.js';
import { S, emit, on } from '../../store.js';
import { restoreTheme } from '../../canvas/theme.js';

/** The tokens as the canvas shows them: loaded once, kept fresh, changed through the API with undo. */

export const GROUP = { color: 'Colours', type: 'Type', space: 'Spacing', radius: 'Radius', shadow: 'Shadows', motion: 'Motion', other: 'Other' };
export const KIND = { color: 'Colour', type: 'Type', space: 'Spacing', radius: 'Radius', shadow: 'Shadow', motion: 'Motion', other: 'Token' };

let data = null; // {tokens, sets, findings, formats, version}
let loading = false;
export const tokenData = () => data;

export async function refresh() {
  if (loading) return;
  loading = true;
  const d = await attempt(() => api('GET', '/api/tokens'));
  loading = false;
  if (d) data = d;
  if (d) restoreTheme(scopesOf());
  emit('tokens');
}

export function initTokens() {
  on('tokens-changed', refresh);
  // Loaded with the project, so a theme chosen earlier is back on the screens before the tab is opened.
  on('state', () => (!data ? refresh() : S.tokenInfo && S.tokenInfo.version !== data.version && refresh()));
}

/** Scopes the tokens define besides the base, a dark theme first. */
export function scopesOf(tokens = data?.tokens || []) {
  const all = [...new Set(tokens.flatMap((t) => Object.keys(t.scopes || {})))];
  return all.sort((a, b) => /dark/i.test(b) - /dark/i.test(a));
}
export const darkScope = (tokens) => scopesOf(tokens).find((s) => /dark/i.test(s)) || null;

/** A token's value in a scope; undefined when the scope does not change it. */
export const valueIn = (t, scope) => (!scope || scope === (t.scope || ':root') ? t.value : t.scopes?.[scope]);
export const shownValue = (t, scope = S.theme) => valueIn(t, scope) ?? t.value;

/** Follows var(--other) so an alias shows what it points at. */
export function resolve(value, scope = S.theme, depth = 0) {
  if (!value || depth > 6 || !value.includes('var(')) return value;
  const next = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (_m, name, fallback) => {
    const t = data?.tokens.find((x) => x.name === name);
    return (t && shownValue(t, scope)) || fallback || 'transparent';
  });
  return resolve(next, scope, depth + 1);
}

const probe = document.createElement('canvas').getContext('2d');
/** `#rrggbb` when the browser reads the value as an opaque colour; otherwise null. */
export function toHex(value) {
  probe.fillStyle = '#000001';
  probe.fillStyle = value || '';
  const out = probe.fillStyle;
  return /^#[0-9a-f]{6}$/.test(out) && (out !== '#000001' || /^#0{4}01$|rgb/.test(value)) ? out : null;
}

const put = (t, value, scope) => api('PUT', '/api/tokens', { name: t.name, value, set: t.set, ...(scope ? { scope } : {}) });

/** Changes a value, in a scope or the base, with undo. An empty value in a scope is refused: the base shows through. */
export async function setValue(t, value, scope = null) {
  const before = valueIn(t, scope);
  if (value === before || (!value && !scope)) return false;
  if (value && t.group === 'color' && !value.includes('var(') && !CSS.supports('color', value)) {
    toast(`${value} is not a colour. Try #2468f2, rgb(36 104 242) or var(--other).`, { error: true });
    return false;
  }
  if (!(await attempt(() => put(t, value, scope)))) return false;
  record({ label: `${t.name} change`, undo: () => put(t, before ?? t.value, scope), redo: () => put(t, value, scope) });
  await refresh();
  return true;
}

export async function create(name, value, extra = {}) {
  const r = await attempt(() => api('PUT', '/api/tokens', { name, value, ...extra }));
  if (!r) return null;
  record({ label: 'new token', undo: () => api('DELETE', '/api/tokens', { name, set: r.set }), redo: () => api('PUT', '/api/tokens', { name, value, ...extra, set: r.set }) });
  await refresh();
  return r;
}

const restore = async (t) => {
  await api('PUT', '/api/tokens', { name: t.name, value: t.value, set: t.set, type: t.type, ...(t.description ? { description: t.description } : {}) });
  for (const [scope, value] of Object.entries(t.scopes || {})) await api('PUT', '/api/tokens', { name: t.name, value, set: t.set, scope });
};

export async function remove(t) {
  if (!(await attempt(() => api('DELETE', '/api/tokens', { name: t.name, set: t.set })))) return false;
  record({ label: `${t.name} delete`, undo: () => restore(t), redo: () => api('DELETE', '/api/tokens', { name: t.name, set: t.set }) });
  toast(`Deleted ${t.name}. ⌘Z brings it back`);
  await refresh();
  return true;
}

export async function duplicate(t) {
  const names = new Set(data.tokens.map((x) => x.name));
  let name = `${t.name}-copy`;
  for (let n = 2; names.has(name); n++) name = `${t.name}-copy-${n}`;
  const copy = { ...t, name };
  await restore(copy);
  record({ label: 'token copy', undo: () => api('DELETE', '/api/tokens', { name, set: t.set }), redo: () => restore(copy) });
  await refresh();
  return data.tokens.find((x) => x.name === name);
}

/** Renames a token and every use of it in the screens, stylesheets and components of taste/. */
export async function rename(t, to) {
  const next = to.startsWith('--') ? to : `--${to}`;
  if (next === t.name) return t;
  const r = await attempt(() => api('PATCH', '/api/tokens', { name: t.name, to: next, set: t.set }));
  if (!r) return null;
  record({ label: 'token rename', undo: () => api('PATCH', '/api/tokens', { name: next, to: t.name, set: t.set }), redo: () => api('PATCH', '/api/tokens', { name: t.name, to: next, set: t.set }) });
  toast(r.files.length ? `Renamed to ${next} and in ${r.files.length} file${r.files.length > 1 ? 's' : ''}` : `Renamed to ${next}`);
  await refresh();
  return data.tokens.find((x) => x.name === next);
}
