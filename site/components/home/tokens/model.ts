/** The four tokens this page is built on, and the maths to keep text readable on any accent. */
export interface Tokens { accent: string; radius: number; text: number; space: number }

export const ACCENTS = [
  ['Signal blue', '#2468f2'], ['Harbour teal', '#0b5f6a'], ['Buoy red', '#c8321f'], ['Kelp green', '#1f7a45'], ['Night plum', '#6b2f73'], ['Lamp yellow', '#f0b429'],
] as const;
export const START: Tokens = { accent: '#2468f2', radius: 8, text: 16, space: 16 };

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** White or near-black, whichever reads better on the colour, and how well it reads. */
export function textOn(hex: string) {
  const at = light(hex);
  const [white, dark] = [ratio(1, at), ratio(light('#10131a'), at)];
  return white >= 4.5 || white > dark ? { colour: '#ffffff', name: 'White', ratio: white } : { colour: '#10131a', name: 'Ink', ratio: dark };
}

/** The CSS variables a set of tokens writes on the page. Defaults write nothing, so both themes keep their own. */
export function toCss(tokens: Tokens): Record<string, string> {
  const css: Record<string, string> = {};
  if (tokens.accent !== START.accent) Object.assign(css, { '--accent': tokens.accent, '--on-accent': textOn(tokens.accent).colour });
  if (tokens.radius !== START.radius) css['--radius'] = `${tokens.radius}px`;
  if (tokens.text !== START.text) css['--type'] = String(tokens.text / START.text);
  if (tokens.space !== START.space) css['--space'] = String(tokens.space / START.space);
  return css;
}

/** The tokens file, line by line, in the format Taste writes. `changed` marks what differs from the start. */
export function toFile(tokens: Tokens): { text: string; changed?: boolean }[] {
  const ink = textOn(tokens.accent).colour;
  return [
    { text: '{' },
    { text: '  "color": {' },
    { text: `    "accent": { "$value": "${tokens.accent}" },`, changed: tokens.accent !== START.accent },
    { text: `    "on-accent": { "$value": "${ink}" }`, changed: tokens.accent !== START.accent },
    { text: '  },' },
    { text: '  "dimension": {' },
    { text: `    "radius": { "$value": "${tokens.radius}px" },`, changed: tokens.radius !== START.radius },
    { text: `    "text-body": { "$value": "${tokens.text}px" },`, changed: tokens.text !== START.text },
    { text: `    "space-4": { "$value": "${tokens.space}px" }`, changed: tokens.space !== START.space },
    { text: '  }' },
    { text: '}' },
  ];
}
