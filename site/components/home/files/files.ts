/** A line of a file: unchanged, taken out or added. */
export interface Line { kind: 'same' | 'cut' | 'add'; text: string }
export interface Entry { path: string; name: string; depth: number; what: string; lines: Line[] }
const same = (text: string): Line => ({ kind: 'same', text });

/** The folder of the demo project, and one honest look inside each file. Shapes follow docs/FORMAT.md. */
export const FILES: Entry[] = [
  {
    path: 'pages/app/01-departures.html', name: '01-departures.html', depth: 2, what: 'A screen is HTML or JSX that uses your own CSS.',
    lines: [
      same('<header class="head">'), same('  <h1>Departures</h1>'),
      { kind: 'cut', text: '  <button class="btn btn-primary">' }, { kind: 'add', text: '  <button class="btn">' },
      same('    Schedule a departure'), same('  </button>'), same('</header>'),
    ],
  },
  {
    path: 'pages/app/layout.json', name: 'layout.json', depth: 2, what: 'Where each screen sits on the canvas.',
    lines: [
      same('{'), same('  "01-departures.html":'), same('    { "x": 0, "y": 0, "w": 1280, "h": 800 },'),
      same('  "02-berth-settings.html":'), { kind: 'cut', text: '    { "x": 1400, "y": 0, "w": 1280, "h": 800 },' }, { kind: 'add', text: '    { "x": 1400, "y": 240, "w": 1280, "h": 800 },' },
      same('  "03-departures-phone.html":'), same('    { "x": 2800, "y": 0, "w": 390, "h": 760 }'), same('}'),
    ],
  },
  {
    path: 'pages/moodboard/direction.note.md', name: 'direction.note.md', depth: 2, what: 'A sticky note. Your agent reads it before it designs.',
    lines: [same('Harbour boards: big times, small everything'), same('else. Status is a dot and two words, never'), same('a coloured row.')],
  },
  {
    path: 'comments/c1.json', name: 'c1.json', depth: 2, what: 'One comment, with the element it is pinned to and the reply.',
    lines: [
      same('{'), same('  "item": "app/01-departures.html",'), same('  "anchor": { "tag": "button", "line": 16 },'),
      same('  "body": "Too loud next to the title.",'), { kind: 'cut', text: '  "status": "open",' }, { kind: 'add', text: '  "status": "addressed",' },
      { kind: 'add', text: '  "thread": [{ "by": "agent", "text": "Quieter button" }]' }, same('}'),
    ],
  },
  {
    path: 'tokens/tokens.tokens.json', name: 'tokens.tokens.json', depth: 2, what: 'Design tokens in the DTCG format, one file per set.',
    lines: [
      same('{'), same('  "color": {'), { kind: 'cut', text: '    "color-accent": { "$value": "#2f55c8" }' }, { kind: 'add', text: '    "color-accent": { "$value": "#1b2f6b" }' }, same('  }'), same('}'),
    ],
  },
];
