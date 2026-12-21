import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TasteError, slug, writeFile } from './util.js';

/**
 * What a comment carries besides its words: files the person pasted or
 * dropped (screenshots, specs, PDFs) and the things it @mentions (a screen,
 * a page, an element, a component, a token, another design). Files live in
 * taste/comments/files/, one per upload; mentions are small records on the
 * comment, so an agent can find what the person meant without guessing.
 */

export const FILES_DIR = 'comments/files';
export const MAX_FILE = 25 << 20;
export const REF_KINDS = ['screen', 'reference', 'page', 'element', 'component', 'token', 'canvas'];

const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/avif': '.avif', 'application/pdf': '.pdf', 'text/plain': '.txt', 'text/markdown': '.md', 'application/json': '.json', 'text/csv': '.csv' };
const TYPE = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));
TYPE['.jpeg'] = 'image/jpeg';

/** The MIME type of an attachment, from its name. */
export const typeOf = (name) => TYPE[path.extname(name).toLowerCase()] || 'application/octet-stream';

/** Writes one uploaded file and returns its record: `{path, name, type, size}`, path relative to taste/. */
export function saveAttachment(project, { name = '', type = '', data }) {
  if (!data?.length) throw new TasteError('That file is empty.');
  if (data.length > MAX_FILE) throw new TasteError('A file on a comment can be up to 25 MB.');
  name = path.basename(String(name)).slice(0, 120);
  const ext = ((name && path.extname(name)) || EXT[type] || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
  const stem = name ? slug(name.slice(0, name.length - path.extname(name).length)).slice(0, 40) : '';
  const base = stem && stem !== 'untitled' ? stem : String(type).startsWith('image/') ? 'pasted-image' : 'file';
  const file = `${base}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}${ext}`;
  writeFile(path.join(project.root, FILES_DIR, file), data);
  return { path: `${FILES_DIR}/${file}`, name: name || file, type: type && type !== 'application/octet-stream' ? String(type).slice(0, 80) : typeOf(file), size: data.length };
}

/** The absolute path of an attachment, or null when the name is not one. */
export function attachmentPath(project, name) {
  if (!/^[^/\\]+$/.test(name) || name.startsWith('.')) return null;
  return path.join(project.root, FILES_DIR, name);
}

const SHOWN = /\.(png|jpe?g|webp|gif|avif|pdf|txt|md|csv|json)$/i;

/**
 * Headers for serving an attachment from the canvas's own origin. A pasted
 * file is not trusted: nothing in it may run, and what a browser would run
 * (HTML, SVG opened on its own, scripts) downloads instead.
 */
export const attachmentHeaders = (name) => ({
  'cache-control': 'private, max-age=31536000, immutable',
  'x-content-type-options': 'nosniff',
  ...(/\.pdf$/i.test(name) ? {} : { 'content-security-policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" }),
  ...(SHOWN.test(name) ? {} : { 'content-disposition': 'attachment' }),
});

const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : undefined);

/** Only the files a client may claim: records that point inside comments/files. */
export function cleanFiles(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((f) => f && typeof f.path === 'string' && /^comments\/files\/[^/\\]+$/.test(f.path) && !f.path.includes('..'))
    .slice(0, 20)
    .map((f) => ({ path: f.path, name: str(f.name, 120) || f.path.split('/').pop(), type: str(f.type, 80) || typeOf(f.path), size: Number.isFinite(f.size) ? f.size : undefined }));
}

/** Only well-formed mentions, with the fields each kind uses. */
export function cleanRefs(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list.slice(0, 30)) {
    if (!r || !REF_KINDS.includes(r.kind) || typeof r.label !== 'string' || !r.label.trim()) continue;
    const ref = { kind: r.kind, label: r.label.trim().slice(0, 80), id: str(r.id, 400) };
    if (r.kind === 'element') {
      ref.item = str(r.item, 400);
      const a = r.anchor || {};
      ref.anchor = Object.fromEntries(['selector', 'tag', 'text', 'layer', 'component', 'classes', 'id'].map((k) => [k, str(a[k], 300)]).filter(([, v]) => v));
      if (Number.isFinite(a.line)) ref.anchor.line = a.line;
    }
    if (r.kind === 'component' && r.file) ref.file = str(r.file, 400);
    out.push(JSON.parse(JSON.stringify(ref)));
  }
  return out;
}

/** Removes the files of a comment and its replies. */
export function removeAttachments(project, c) {
  for (const f of [...(c.files || []), ...(c.thread || []).flatMap((r) => r.files || [])]) {
    const abs = attachmentPath(project, f.path.split('/').pop());
    if (abs) fs.rmSync(abs, { force: true });
  }
}

const kb = (n) => (!Number.isFinite(n) ? '' : n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

/** One line per file, for the digest an agent reads. */
export const fileLines = (files = [], pad = '  ') => files.map((f) => `${pad}file: taste/${f.path}  (${[f.type?.startsWith('image/') ? 'image' : f.type, kb(f.size), f.name !== f.path.split('/').pop() ? `"${f.name}"` : ''].filter(Boolean).join(', ')})`);

/** Where a mention points, in words an agent can act on. `describe` words an element's anchor. */
export function refTarget(r, describe = () => '') {
  if (r.kind === 'page') return `page taste/pages/${r.id}/`;
  if (r.kind === 'screen') return `screen taste/pages/${r.id}`;
  if (r.kind === 'reference') return `reference taste/pages/${r.id}`;
  if (r.kind === 'element') return `element in taste/pages/${r.item}${r.anchor?.line ? ':' + r.anchor.line : ''}  ${describe(r.anchor)}`.trimEnd();
  if (r.kind === 'component') return `component ${r.id}${r.file ? `  taste/kit/${r.file}` : ''}`;
  if (r.kind === 'token') return `token --${String(r.id || r.label).replace(/^-+/, '')}`;
  if (r.kind === 'canvas') return `another design, at ${r.id}`;
  return r.kind;
}

export const refLines = (refs = [], describe, pad = '  ') => refs.map((r) => `${pad}@${r.label} → ${refTarget(r, describe)}`);

/** Image attachments an agent can be shown: the newest few, small enough to send. */
export function imageFiles(project, comments, max = 4) {
  const out = [];
  for (const c of comments) {
    for (const f of [...(c.files || []), ...(c.thread || []).flatMap((r) => r.files || [])]) {
      if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.type || '')) continue;
      const abs = attachmentPath(project, f.path.split('/').pop());
      if (!abs || (f.size && f.size > 4 << 20)) continue;
      try {
        if (fs.statSync(abs).isFile()) out.push(abs);
      } catch {}
    }
  }
  return out.slice(-max);
}
