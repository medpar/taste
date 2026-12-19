import { api, load } from '../api.js';
import { attempt, toast } from '../dom.js';
import { S, item, select } from '../store.js';
import { pasteHtml, pasteItems, pasteUrl } from './actions.js';
import { insertAfterPicked } from './structure.js';
import { addImages, addNote } from './tools.js';
import { center } from './view.js';

/** Commands shared by menus, panels and keys: live screens, and what a paste becomes. */

export async function forkLive(it) {
  toast('Capturing the screen as a draft');
  const r = await attempt(() => api('POST', '/api/fork', { id: it.id }));
  if (!r) return;
  await load().catch(() => {});
  if (r.id) select([r.id]);
  toast('Draft created next to the live screen');
}

export async function checkLive(it) {
  const r = await attempt(() => api('POST', '/api/sync', { ids: [it.id] }));
  const x = r?.results[0];
  if (x) toast(x.status === 'error' ? x.error : x.status === 'changed' ? 'This screen changed since the last sync' : 'No change since the last sync', { error: x.status === 'error' });
}

const looksLikeHtml = (s) => /^\s*<([a-z][\w-]*)[\s>][\s\S]*<\/\1>\s*$/i.test(s) || /^\s*<(main|section|div|header|nav|article|form|ul|table)\b[\s\S]*>\s*$/i.test(s);
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s.trim()) && !/\.(png|jpe?g|gif|webp|svg|avif)(\?|$)/i.test(s.trim());

/**
 * What pasted text becomes: copied canvas items come back as copies, markup
 * becomes a draft screen, a URL a live screen, anything else a sticky note.
 */
export function pasteText(text) {
  if (!text?.trim()) return false;
  if (pasteItems(text)) return true;
  // Markup pasted while an element of a draft is picked goes right after that element.
  if (S.element && /^\s*<[a-z][\s\S]*>\s*$/i.test(text) && ['html', 'jsx'].includes(item(S.element.item)?.kind)) return insertAfterPicked(text.trim()), true;
  if (looksLikeHtml(text)) return pasteHtml(text.trim()), true;
  if (isUrl(text)) return pasteUrl(text.trim()), true;
  const c = center();
  addNote(c.x - 130, c.y - 100, text.trim());
  return true;
}

/** Paste from a menu, where there is no paste event: read the clipboard directly. */
export async function pasteFromClipboard() {
  try {
    const entries = await navigator.clipboard.read();
    const images = [];
    for (const entry of entries) {
      const type = entry.types.find((t) => t.startsWith('image/'));
      if (type) images.push(new File([await entry.getType(type)], 'pasted', { type }));
    }
    if (images.length) return addImages(images, center(), true);
    const text = await navigator.clipboard.readText();
    if (!pasteText(text)) toast('The clipboard is empty.');
  } catch {
    toast('Press ⌘V to paste here.');
  }
}
