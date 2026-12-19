import { S, emit } from '../store.js';
import * as frames from './frames.js';

/**
 * A token scope shown on every screen of the canvas, such as a dark theme. The
 * frame agent puts the scope's attribute or class on the page; a scope written
 * as a prefers-color-scheme query is met by the frame's colour scheme instead.
 */

const key = () => `taste.theme:${S.project?.name || ''}`;

export function setTheme(scope) {
  S.theme = scope || null;
  try {
    scope ? localStorage.setItem(key(), scope) : localStorage.removeItem(key());
  } catch {}
  for (const id of frames.mounted()) themeFrame(id);
  emit('theme');
}

/** The scope remembered for this project, once its tokens are known. */
let restored = false;
export function restoreTheme(scopes) {
  if (restored) return;
  restored = true;
  let saved = null;
  try {
    saved = localStorage.getItem(key());
  } catch {}
  if (saved && scopes.includes(saved) && saved !== S.theme) setTheme(saved);
}

export function themeFrame(id) {
  const scope = S.theme || '';
  frames.send(id, { t: 'theme', scope });
  const iframe = frames.frameOf(id);
  const media = /prefers-color-scheme:\s*(dark|light)/.exec(scope);
  if (iframe) iframe.style.colorScheme = media ? media[1] : '';
}
