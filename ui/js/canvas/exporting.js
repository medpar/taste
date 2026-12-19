import { api } from '../api.js';
import { attempt, h, toast } from '../dom.js';

/** Getting screens out: a PNG on the clipboard, PNG files or one PDF in ~/Downloads/Taste. */

/** ⇧⌘C: the screen, or one element of it, as a PNG on the clipboard. */
export function copyPng(id, selector) {
  toast(selector ? 'Copying the element as PNG' : 'Copying the screen as PNG');
  const blob = api('POST', '/api/shot', { id, scale: 2, selector }).then((r) => fetch(r.url).then((res) => res.blob()));
  // The clipboard write has to start inside the key press or click; the image arrives when it is ready.
  return attempt(() => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(() => toast('Copied as PNG')));
}

/** ⇧⌘E: PNG files, or one PDF of several screens. */
export async function exportItems(ids, { format = 'png', selector, name, scale = 2 } = {}) {
  if (!ids.length) return toast('Select the screens to export.');
  toast(format === 'pdf' ? `Making a PDF of ${ids.length} screens` : ids.length > 1 ? `Exporting ${ids.length} screens` : 'Exporting');
  const r = await attempt(() => api('POST', '/api/export', { ids, format, selector, name, scale }));
  if (!r) return;
  const first = r.files[0];
  const el = h('div', {}, `Saved to ~/Downloads/Taste${r.files.length > 1 ? ` (${r.files.length} files)` : ''}. `, h('button.toast-link', { onclick: () => api('POST', '/api/reveal', { file: first }) }, 'Show'));
  toast(el);
}
