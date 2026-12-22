/** The tokens this page is built on: the two colours that swap places down it, and three sizes. */
export interface Tokens { ground: string; ink: string; radius: number; text: number; space: number }

export const PAIRS = [
  ['Paper and ink', '#dbe6f4', '#1b2f6b'],
  ['Sky and ultramarine', '#bcd6ff', '#0c29b4'],
  ['Lagoon and deep sea', '#b5e2ea', '#04394f'],
  ['Mist and steel', '#cfd9e4', '#253c55'],
  ['Cornflower and midnight', '#a4bff5', '#0a1440'],
] as const;
export const START: Tokens = { ground: PAIRS[0][1], ink: PAIRS[0][2], radius: 8, text: 17, space: 16 };

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** How well two colours read on each other, from 1 to 21. */
export function contrast(one: string, two: string) {
  const [a, b] = [light(one), light(two)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The CSS variables a set of tokens writes on the page. What is unchanged writes nothing. */
export function toCss(tokens: Tokens): Record<string, string> {
  const css: Record<string, string> = {};
  if (tokens.ground !== START.ground) css['--light'] = tokens.ground;
  if (tokens.ink !== START.ink) css['--deep'] = tokens.ink;
  if (tokens.radius !== START.radius) css['--radius'] = `${tokens.radius}px`;
  if (tokens.text !== START.text) css['--type'] = String(tokens.text / START.text);
  if (tokens.space !== START.space) css['--space'] = String(tokens.space / START.space);
  return css;
}
export const NAMES = ['--light', '--deep', '--radius', '--type', '--space'];

/** The tokens file, line by line, in the format Taste writes. `changed` marks what differs from the start. */
export function toFile(tokens: Tokens): { text: string; changed?: boolean }[] {
  const line = (key: keyof Tokens, name: string, unit: string, last?: boolean) => ({ text: `    "${name}": { "$value": "${tokens[key]}${unit}" }${last ? '' : ','}`, changed: tokens[key] !== START[key] });
  return [
    { text: '{' },
    { text: '  "color": {' }, line('ground', 'ground', ''), line('ink', 'ink', '', true), { text: '  },' },
    { text: '  "dimension": {' }, line('radius', 'radius', 'px'), line('text', 'text-body', 'px'), line('space', 'space-4', 'px', true), { text: '  }' },
    { text: '}' },
  ];
}
