/**
 * The agent on this page: a small script that knows a few words. It turns a comment into style
 * changes and says what it did. In Taste, Claude Code or Codex reads the comment instead.
 */
export interface Edit {
  /** What to write on the element, as CSS properties. */
  styles: Record<string, string>;
  text?: string;
  remove?: boolean;
  undo?: boolean;
  /** One or two short bullets, as an agent answers in Taste. */
  said: string[];
}

const COLOURS: Record<string, string> = {
  red: '#d63a2f', blue: '#2468f2', green: '#1f8a4c', yellow: '#e0a800', orange: '#e2711d', pink: '#d6417f', purple: '#7a4bd6',
  teal: '#0b7a86', brown: '#8a5a34', gold: '#b8860b', navy: '#1d3a8a', black: '#000000', white: '#ffffff', grey: '#80868d', gray: '#80868d',
};
const px = (value: string) => Number.parseFloat(value) || 0;
const round = (n: number) => Math.round(n * 10) / 10;

function mix(colour: string, to: number, share: number) {
  const parts = colour.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return `rgb(${parts.slice(0, 3).map((c) => Math.round(c + (to - c) * share)).join(', ')})`;
}
const painted = (style: CSSStyleDeclaration) => !/(, 0\)|transparent)$/.test(style.backgroundColor);

/** A colour goes on the fill when the element has one, and on its text when it does not. */
const paint = (fill: boolean, colour: string): Record<string, string> => (fill ? { 'background-color': colour } : { color: colour });

type Rule = [RegExp, (ctx: { style: CSSStyleDeclaration; words: string; raw: string; match: RegExpMatchArray; much: boolean }) => Partial<Edit> | null];

/** Tried in order; every rule that matches adds to the edit, so "bigger and red" does both. */
const RULES: Rule[] = [
  [/\b(undo|revert|put (it|that) back|go back)\b/, () => ({ undo: true, said: ['Put it back as it was'] })],
  [/(?:say|change (?:it |this )?to|rename (?:it |this )?to|write)\s+["“'](.+?)["”']/i, ({ match }) => ({ text: match[1], said: [`Now it says "${match[1]}"`] })],
  [/\b(remove|delete|cut (it|this)|get rid|hide|drop (it|this))\b/, () => ({ remove: true, said: ['Removed it', 'Undo brings it back'] })],
  [/\b(gradient)\b/, () => ({ styles: { 'background-image': 'linear-gradient(90deg, #667eea, #c084fc)', color: '#ffffff' }, said: ['Added a gradient', 'Someone just had one removed upstairs'] })],
  [/\b(make it pop|pop|wow|more exciting)\b/, ({ style }) => ({ styles: { 'font-weight': '800', 'font-size': `${round(px(style.fontSize) * 1.15)}px` }, said: ['Heavier, and 15% bigger', '"Pop" is not a CSS property, so I guessed'] })],
  [/\b(bigger|larger|huge|increase|too small)\b|(?<!too )\b(big|large)\b/, ({ style, much, words }) => {
    const by = much || /huge/.test(words) ? 1.6 : 1.25;
    return { styles: { 'font-size': `${round(px(style.fontSize) * by)}px` }, said: [`${Math.round((by - 1) * 100)}% bigger`] };
  }],
  [/\b(smaller|tiny|reduce|too (big|large))\b|(?<!too )\bsmall\b/, ({ style, much, words }) => {
    const by = much || /tiny/.test(words) ? 0.6 : 0.8;
    return { styles: { 'font-size': `${round(px(style.fontSize) * by)}px` }, said: [`${Math.round((1 - by) * 100)}% smaller`] };
  }],
  [/#([0-9a-f]{6}|[0-9a-f]{3})\b/, ({ style, match }) => ({ styles: paint(painted(style), match[0]), said: [`Set the colour to ${match[0]}`] })],
  [new RegExp(`\\b(${Object.keys(COLOURS).join('|')})\\b`), ({ style, match, words }) => {
    const colour = COLOURS[match[1]];
    const fill = painted(style) || /background|fill/.test(words);
    return { styles: { ...paint(fill, colour), ...(fill ? { color: match[1] === 'white' ? '#17191c' : '#ffffff' } : {}) }, said: [`${match[1][0].toUpperCase()}${match[1].slice(1)} ${fill ? 'background' : 'text'}`] };
  }],
  [/\b(darker|dark)\b/, ({ style }) => ({ styles: paint(painted(style), mix(painted(style) ? style.backgroundColor : style.color, 0, 0.4)), said: [painted(style) ? 'Darker background' : 'Darker text'] })],
  [/\b(lighter|brighter)\b/, ({ style }) => ({ styles: paint(painted(style), mix(painted(style) ? style.backgroundColor : style.color, 255, 0.35)), said: [painted(style) ? 'Lighter background' : 'Lighter text'] })],
  [/\b(quieter|quiet|calmer|subtle|too loud|softer|less)\b/, () => ({ styles: { opacity: '0.6', 'font-weight': '450' }, said: ['Lighter weight, less contrast'] })],
  [/\b(rounder|round|rounded|pill)\b/, ({ style, words }) => {
    const radius = /pill/.test(words) ? 999 : Math.max(14, px(style.borderRadius) * 2);
    return { styles: { 'border-radius': `${radius}px`, ...(painted(style) ? {} : { 'background-color': 'color-mix(in srgb, var(--accent) 14%, transparent)' }) }, said: [painted(style) ? `Corners at ${radius}px` : 'Gave it a tint, so the round corners show'] };
  }],
  [/\b(square|sharp|sharper)\b/, () => ({ styles: { 'border-radius': '0px' }, said: ['Square corners'] })],
  [/\b(rotate|tilt|crooked|angle)\b/, ({ words }) => {
    const angle = /-?\d+/.exec(words)?.[0] ?? '-3';
    return { styles: { rotate: `${angle}deg` }, said: [`Turned it ${Math.abs(Number(angle))} degrees`] };
  }],
  [/\b(straight|straighten)\b/, () => ({ styles: { rotate: '0deg' }, said: ['Straight again'] })],
  [/\b(serif)\b/, ({ words }) => (/sans/.test(words) ? { styles: { 'font-family': 'system-ui, sans-serif' }, said: ['Set in the system sans'] } : { styles: { 'font-family': 'ui-serif, "New York", Georgia, serif' }, said: ['Set in a serif'] })],
  [/\b(mono|monospace)\b/, () => ({ styles: { 'font-family': 'ui-monospace, Menlo, monospace' }, said: ['Set in a monospace'] })],
  [/\b(bold|bolder|heavier)\b/, () => ({ styles: { 'font-weight': '800' }, said: ['Bolder'] })],
  [/\b(thin|thinner|light weight|lightweight)\b/, () => ({ styles: { 'font-weight': '400' }, said: ['Regular weight'] })],
  [/\b(italic|slanted)\b/, () => ({ styles: { 'font-style': 'italic' }, said: ['Italic'] })],
  [/\b(underline|underlined)\b/, () => ({ styles: { 'text-decoration': 'underline' }, said: ['Underlined'] })],
  [/\b(shadow)\b/, () => ({ styles: { 'box-shadow': '0 18px 40px -16px rgb(0 0 0 / 0.45)' }, said: ['Added a shadow'] })],
  [/\b(spacing|space|air|breathe|breathing)\b/, () => ({ styles: { 'letter-spacing': '0.02em', 'line-height': '1.6' }, said: ['Opened the lines and the letters'] })],
];

/** Reads a comment about an element and answers with an edit, or null when it knows none of the words. */
export function readComment(raw: string, el: HTMLElement): Edit | null {
  const style = getComputedStyle(el);
  const words = raw.toLowerCase();
  const much = /\b(much|way|a lot|really|very)\b/.test(words);
  const edit: Edit = { styles: {}, said: [] };
  for (const [pattern, act] of RULES) {
    const match = pattern.source.includes('say|') ? raw.match(pattern) : words.match(pattern);
    const part = match && act({ style, words, raw, match, much });
    if (!part) continue;
    Object.assign(edit, { ...part, styles: { ...edit.styles, ...part.styles }, said: [...edit.said, ...(part.said ?? [])].slice(0, 2) });
    if (edit.undo || edit.remove || edit.text) break;
  }
  return edit.said.length ? edit : null;
}
