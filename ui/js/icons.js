/** The icon set: 16px, 1.5 stroke. An icon exists only where a tool or an item kind needs one. */
const PATHS = {
  select: '<path d="M3.2 2.6l3.5 10.2 1.7-4.4 4.4-1.7z"/>',
  comment: '<path d="M8 2.8c3 0 5.2 1.9 5.2 4.6S11 12 8 12c-.6 0-1.1-.1-1.6-.2L3.5 13.3l.6-2.7C3.300 9.800 2.800 8.700 2.800 7.400 2.800 4.700 5 2.800 8 2.800z"/>',
  note: '<path d="M3 3h10v6.5L9.500 13H3z"/><path d="M13 9.500H9.500V13"/>',
  hand: '<path d="M5.500 8V3.800a1 1 0 0 1 2 0V7m0-.5V3a1 1 0 0 1 2 0v4m0-.300V4a1 1 0 0 1 2 0v5.200c0 2.400-1.600 4.300-4 4.300-1.800 0-2.800-.8-3.700-2.300L3 9.700a1 1 0 0 1 1.700-1l.8 1"/>',
  left: '<rect x="2.500" y="3" width="11" height="10" rx="2"/><path d="M6.500 3v10"/>',
  right: '<rect x="2.500" y="3" width="11" height="10" rx="2"/><path d="M9.500 3v10"/>',
  sync: '<path d="M13 8a5 5 0 0 1-8.800 3.300M3 8a5 5 0 0 1 8.800-3.300"/><path d="M12.200 2.300v2.600H9.600M3.800 13.700v-2.600h2.600"/>',
  plus: '<path d="M8 3.500v9M3.500 8h9"/>',
  tidy: '<rect x="2.500" y="2.500" width="4.500" height="4.500" rx="1"/><rect x="9" y="2.500" width="4.500" height="4.500" rx="1"/><rect x="2.500" y="9" width="4.500" height="4.500" rx="1"/><rect x="9" y="9" width="4.500" height="4.500" rx="1"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  check: '<path d="M3.500 8.300l3 3 6-6.600"/>',
  prev: '<path d="M9.500 4L5.500 8l4 4"/>',
  next: '<path d="M6.500 4l4 4-4 4"/>',
  html: '<rect x="2.500" y="3" width="11" height="10" rx="1.500"/>',
  jsx: '<rect x="2.500" y="3" width="11" height="10" rx="1.500"/><path d="M6.500 6.500L5 8l1.500 1.500M9.500 6.500L11 8 9.500 9.500"/>',
  live: '<rect x="2.500" y="3" width="11" height="10" rx="1.500"/><circle cx="8" cy="8" r="1.600" fill="currentColor" stroke="none"/>',
  image: '<rect x="2.500" y="3" width="11" height="10" rx="1.500"/><path d="M3 11l3-3 2.500 2.500L10.500 8.500 13 11"/>',
};
PATHS.noteItem = PATHS.note;

export function icon(name, size = 16) {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`;
  return span.firstChild;
}
