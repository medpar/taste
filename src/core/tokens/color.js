/** Colour maths for the token checks: parsing CSS colours, WCAG contrast, perceptual distance. */

const NAMED = { black: '#000000', white: '#ffffff', transparent: '#00000000', red: '#ff0000', gray: '#808080', grey: '#808080' };

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const num = (s, scale = 1) => (String(s).trim().endsWith('%') ? parseFloat(s) / 100 : parseFloat(s) / scale);

function hslToRgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

const gamma = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const linear = (x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));

function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((x) =>
    clamp01(gamma(x)),
  );
}

/** @returns {[number, number, number, number] | null} sRGB 0..1 with alpha, or null when the value is not a plain colour */
export function parseColor(value) {
  let v = String(value).trim().toLowerCase();
  if (NAMED[v]) v = NAMED[v];
  let m = /^#([0-9a-f]{3,8})$/.exec(v);
  if (m) {
    let hex = m[1];
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    const p = (i) => parseInt(hex.slice(i, i + 2), 16) / 255;
    return [p(0), p(2), p(4), hex.length === 8 ? p(6) : 1];
  }
  m = /^(rgba?|hsla?|oklch|oklab)\(([^()]+)\)$/.exec(v);
  if (!m) return null;
  const parts = m[2].replace(/[,/]/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length < 3 || parts.some((p) => !/^-?[\d.]+(%|deg)?$/.test(p))) return null;
  const alpha = parts[3] === undefined ? 1 : clamp01(num(parts[3]));
  if (m[1].startsWith('rgb')) return [clamp01(num(parts[0], 255)), clamp01(num(parts[1], 255)), clamp01(num(parts[2], 255)), alpha];
  if (m[1].startsWith('hsl')) return [...hslToRgb(parseFloat(parts[0]), num(parts[1], 100), num(parts[2], 100)), alpha];
  const L = num(parts[0]);
  if (m[1] === 'oklab') return [...oklabToRgb(L, num(parts[1], 1) * (parts[1].endsWith('%') ? 0.4 : 1), num(parts[2], 1) * (parts[2].endsWith('%') ? 0.4 : 1)), alpha];
  const C = num(parts[1], 1) * (parts[1].endsWith('%') ? 0.4 : 1);
  const h = (parseFloat(parts[2]) * Math.PI) / 180;
  return [...oklabToRgb(L, C * Math.cos(h), C * Math.sin(h)), alpha];
}

export const isColor = (value) => parseColor(value) !== null || /^(color-mix|color|lab|lch|hwb|light-dark)\(/i.test(String(value).trim());

/** Flattens a translucent colour onto an opaque background. */
export const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);

const luminance = (c) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);

/** WCAG 2 contrast ratio between two opaque colours. */
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = la > lb ? la : lb;
  const lo = la > lb ? lb : la;
  return (hi + 0.05) / (lo + 0.05);
}

export function toOklab(c) {
  const r = linear(c[0]);
  const g = linear(c[1]);
  const b = linear(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export const oklabDistance = (x, ax, y, ay) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) + Math.abs(ax - ay) * 0.5;

/** Perceptual distance in OKLab. About 0.02 is the smallest step most people notice. */
export function distance(a, b) {
  return oklabDistance(toOklab(a), a[3], toOklab(b), b[3]);
}

export const toHex = (c) =>
  '#' +
  c
    .slice(0, c[3] < 1 ? 4 : 3)
    .map((x) =>
      Math.round(clamp01(x) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
