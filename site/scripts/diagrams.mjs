// Draws the diagrams of the README and the site, light and dark, as SVG.
//
//   node site/scripts/diagrams.mjs
//
// Writes site/public/diagrams/*.svg.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../public/diagrams/', import.meta.url));

const THEMES = {
  light: { box: '#ffffff', line: 'rgba(20,22,26,0.16)', ink: '#17181b', muted: '#5b6068', accent: '#2a66e0', tint: 'rgba(42,102,224,0.07)' },
  dark: { box: '#1b1c1f', line: 'rgba(255,255,255,0.14)', ink: '#ececee', muted: '#a2a7ae', accent: '#7ba5ff', tint: 'rgba(123,165,255,0.1)' },
};
const STATUS = { open: '#eda30f', addressed: '#1f9d59', closed: '#9aa0a6' };
const FONT = `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif"`;
const MONO = `font-family="ui-monospace, 'SF Mono', Menlo, Consolas, monospace"`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const text = (t, x, y, { size = 15, fill, weight = 400, anchor = 'start', mono = false } = {}) =>
  `<text x="${x}" y="${y}" ${mono ? MONO : FONT} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(t)}</text>`;

function arrow(c, x1, y1, x2, y2, { both = false } = {}) {
  const id = `a${Math.round(x1)}${Math.round(y1)}${Math.round(x2)}`;
  return `<defs><marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c.muted}"/></marker></defs>
  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c.muted}" stroke-width="1.5" marker-end="url(#${id})"${both ? ` marker-start="url(#${id})"` : ''}/>`;
}

/** You and your agent, both working on the files in taste/. */
function howItFits(c) {
  const W = 1000;
  const H = 420;
  const box = (x, y, w, h, fill = c.box, stroke = c.line) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`;
  const files = ['taste/', 'pages/app/01-home.html', 'pages/app/layout.json', 'comments/c12.json', 'tokens/color.tokens.json'];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  ${box(20, 40, 250, 220)}
  ${text('You', 44, 80, { size: 18, weight: 650, fill: c.ink })}
  ${text('The canvas, in a browser', 44, 112, { fill: c.muted })}
  ${text('or the Mac app', 44, 134, { fill: c.muted })}
  ${text('Look at every screen', 44, 176, { fill: c.ink })}
  ${text('Comment on an element', 44, 200, { fill: c.ink })}
  ${text('Draw, edit, set tokens', 44, 224, { fill: c.ink })}

  ${box(360, 20, 280, 260, c.tint, c.accent)}
  ${text('Your repository', 384, 60, { size: 18, weight: 650, fill: c.ink })}
  ${files.map((f, i) => text(f, i ? 404 : 384, 104 + i * 30, { size: 14, mono: true, fill: i ? c.ink : c.accent })).join('\n  ')}

  ${box(730, 40, 250, 220)}
  ${text('Your agent', 754, 80, { size: 18, weight: 650, fill: c.ink })}
  ${text('Claude Code, Codex, Gemini,', 754, 112, { fill: c.muted })}
  ${text('Antigravity, Cursor', 754, 134, { fill: c.muted })}
  ${text('Edits the files', 754, 176, { fill: c.ink })}
  ${text('Reads comments over MCP', 754, 200, { fill: c.ink })}
  ${text('Checks its work in a shot', 754, 224, { fill: c.ink })}

  ${arrow(c, 276, 150, 354, 150, { both: true })}
  ${arrow(c, 724, 150, 646, 150, { both: true })}
  ${text('files', 315, 140, { size: 13, anchor: 'middle', fill: c.muted })}
  ${text('files', 685, 140, { size: 13, anchor: 'middle', fill: c.muted })}

  ${box(360, 330, 280, 70)}
  ${text('Your app', 384, 360, { size: 16, weight: 650, fill: c.ink })}
  ${text('Live screens render its real routes', 384, 384, { size: 14, fill: c.muted })}
  ${arrow(c, 500, 324, 500, 286, { both: true })}
  ${text('port a design, sync screens', 512, 310, { size: 13, fill: c.muted })}
</svg>
`;
}

/** A comment goes open, addressed, closed; a reopen sends it back. */
function reviewLoop(c) {
  const W = 960;
  const H = 250;
  const steps = [
    ['open', 'You comment', 'on an element of a screen'],
    ['addressed', 'Your agent edits', 'the file and says what changed'],
    ['closed', 'You review', 'and close it, in one pass'],
  ];
  const w = 260;
  const gap = (W - 40 - steps.length * w) / (steps.length - 1);
  const parts = steps.map(([status, title, sub], i) => {
    const x = 20 + i * (w + gap);
    return `<rect x="${x}" y="30" width="${w}" height="120" rx="14" fill="${c.box}" stroke="${c.line}" stroke-width="1.2"/>
  <circle cx="${x + 34}" cy="66" r="13" fill="${STATUS[status]}"/>
  ${text(String(i + 1), x + 34, 71, { size: 14, weight: 700, anchor: 'middle', fill: '#17181b' })}
  ${text(title, x + 58, 72, { size: 17, weight: 650, fill: c.ink })}
  ${text(sub, x + 24, 106, { size: 14, fill: c.muted })}
  ${text(`Status: ${status}`, x + 24, 128, { size: 13, fill: c.muted })}
  ${i < steps.length - 1 ? arrow(c, x + w + 6, 85, x + w + gap - 6, 85) : ''}`;
  });
  const x1 = 20 + w / 2;
  const x3 = 20 + 2 * (w + gap) + w / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  ${parts.join('\n  ')}
  <defs><marker id="back" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c.muted}"/></marker></defs>
  <path d="M${x3} 156 V200 H${x1} V160" fill="none" stroke="${c.muted}" stroke-width="1.5" stroke-dasharray="5 5" marker-end="url(#back)"/>
  ${text('Reopen with a note when it is not right yet', W / 2, 226, { size: 14, anchor: 'middle', fill: c.muted })}
</svg>
`;
}

fs.mkdirSync(out, { recursive: true });
for (const [name, draw] of Object.entries({ 'how-it-fits': howItFits, 'review-loop': reviewLoop })) {
  for (const [theme, colors] of Object.entries(THEMES)) {
    fs.writeFileSync(path.join(out, `${name}-${theme}.svg`), draw(colors));
    console.log(`${name}-${theme}.svg`);
  }
}
