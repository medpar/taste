/** Which element a pointer picks, what it is called, and how its line reads in the file. */
const NAMES: Record<string, string> = { H1: 'Title', H2: 'Heading', H3: 'Heading', P: 'Text', LI: 'Item', BUTTON: 'Button', A: 'Link', CODE: 'Code', DT: 'Term', DD: 'Text', IMG: 'Image', LABEL: 'Label', STRONG: 'Text' };

export function nameOf(el: HTMLElement) {
  if (el.dataset.name) return el.dataset.name;
  if (el.classList.contains('btn')) return 'Button';
  return NAMES[el.tagName] ?? 'Frame';
}

/** The nearest element worth picking under a point, or null over the page's own tools and the bare ground. */
export function pickAt(x: number, y: number): HTMLElement | null {
  const under = document.elementFromPoint(x, y);
  if (!(under instanceof Element) || !under.closest('.home') || under.closest('[data-no-pick], header, .ask, .picking')) return null;
  const el = under.closest<HTMLElement>('[data-name], h2, h3, p, li, dt, dd, code, a, button, label, .sheet');
  return el && el.closest('.part') ? el : null;
}

const tagOf = (el: HTMLElement) => {
  const tag = el.tagName.toLowerCase();
  const own = [...el.classList].find((name) => /^[a-z][a-z-]*$/.test(name));
  return own ? `${tag} class="${own}"` : tag;
};

export type Line = { kind: 'same' | 'cut' | 'add'; text: string };

/** The change as it would read in the screen's file. */
export function diffOf(el: HTMLElement, styles: Record<string, string>, had: Record<string, string>, text?: string, was?: string, removed?: boolean): Line[] {
  const tag = tagOf(el);
  const close = `</${el.tagName.toLowerCase()}>`;
  const short = (value: string) => (value.length > 34 ? `${value.slice(0, 33).trim()}…` : value);
  const inside = short((was ?? el.innerText ?? '').trim().replace(/\s+/g, ' '));
  const css = (list: Record<string, string>) => Object.entries(list).map(([prop, value]) => `${prop}: ${value}`).join('; ');
  const open = (list: Record<string, string>) => `<${tag}${Object.keys(list).length ? ` style="${css(list)}"` : ''}>`;
  if (removed) return [{ kind: 'cut', text: `${open(had)}${inside}${close}` }];
  if (text !== undefined) return [{ kind: 'cut', text: `${open(had)}${inside}${close}` }, { kind: 'add', text: `${open(had)}${short(text)}${close}` }];
  return [{ kind: 'cut', text: open(had) }, { kind: 'add', text: open({ ...had, ...styles }) }, { kind: 'same', text: `  ${inside}` }, { kind: 'same', text: close }];
}
