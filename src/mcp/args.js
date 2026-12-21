import { TasteError } from '../core/util.js';

/**
 * Tool arguments as an agent really sends them. Some send a list or an object
 * as a string of JSON, or one value where a list goes; both are read as what
 * was meant. What is missing is named, with the shape the tool takes, so the
 * agent can call again instead of guessing.
 */

const types = (s) => [].concat(s?.type || []);

function read(schema, v) {
  const t = types(schema);
  if (typeof v === 'string' && !t.includes('string') && (t.includes('array') || t.includes('object')) && /^\s*[[{]/.test(v)) {
    try {
      v = JSON.parse(v);
    } catch {}
  }
  if (typeof v === 'string' && !t.includes('string')) {
    if ((t.includes('number') || t.includes('integer')) && v.trim() && Number.isFinite(+v)) v = +v;
    else if (t.includes('boolean') && /^(?:true|false)$/.test(v)) v = v === 'true';
  }
  if (t.includes('array') && v != null && !Array.isArray(v) && !t.includes(typeof v)) v = [v];
  if (Array.isArray(v) && schema.items) return v.map((x) => read(schema.items, x));
  if (v && typeof v === 'object' && !Array.isArray(v) && schema.properties) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, schema.properties[k] ? read(schema.properties[k], x) : x]));
  return v;
}

const shape = (s) => {
  if (s.enum) return s.enum.map((x) => JSON.stringify(x)).join('|');
  if (types(s).includes('array')) return `[${shape(s.items || {})}, …]`;
  if (s.properties) return `{${Object.entries(s.properties).map(([k, x]) => `${k}${s.required?.includes(k) ? '' : '?'}: ${shape(x)}`).join(', ')}}`;
  return types(s).join('|') || 'any';
};

function missing(schema, v, at = '') {
  if (Array.isArray(v)) return schema.items ? v.flatMap((x, i) => missing(schema.items, x, `${at}[${i}]`)) : [];
  if (!schema.properties) return [];
  if (!v || typeof v !== 'object') return at ? [at] : [];
  const own = (schema.required || []).filter((k) => v[k] === undefined).map((k) => (at ? `${at}.${k}` : k));
  return [...own, ...Object.entries(schema.properties).flatMap(([k, s]) => (v[k] == null ? [] : missing(s, v[k], at ? `${at}.${k}` : k)))];
}

export function readArgs(tool, args) {
  const a = read(tool.inputSchema, args && typeof args === 'object' ? args : {});
  const gone = missing(tool.inputSchema, a);
  if (gone.length) throw new TasteError(`${tool.name} needs ${gone.join(' and ')}. It takes ${shape(tool.inputSchema)}.`);
  return a;
}
