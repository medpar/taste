/** The player's state, shared by its parts, and a small event bus between them. */
export const P = {
  embed: false, // inside the canvas, which it tells when it closes
  screens: [], // every screen of the project: {id, title, page, pageTitle, w, h, src, kind, variant}
  hist: [], // where you have been: {id, url, y}
  at: -1,
  start: null, // the screen the preview opened on, for Restart
  size: 'screen', // screen | desktop | laptop | tablet | mobile | custom
  w: 0, // a custom size, in CSS pixels
  h: 0,
  zoom: 'fit', // 'fit', or a scale
  hints: false, // hotspots always shown
  errors: [], // what the screen on show reported: {message, source, line, kind}
  dead: [], // the names of what leads nowhere on it
  working: false, // an agent is editing it now
  url: '',
  y: 0, // how far it is scrolled
  shown: null, // {w, h, z, device}: what the viewport shows now
};

const subs = new Map();
export function on(names, fn) {
  for (const n of names.split(' ')) {
    if (!subs.has(n)) subs.set(n, new Set());
    subs.get(n).add(fn);
  }
}
export const emit = (name, data) => subs.get(name)?.forEach((fn) => fn(data));

export const here = () => P.hist[P.at] || null;
export const screen = (id) => P.screens.find((s) => s.id === id);
/** The screens of the page the one on show belongs to, in the canvas's order. */
export const siblings = () => {
  const s = screen(here()?.id);
  return P.screens.filter((x) => x.page === s?.page && !x.variant);
};
