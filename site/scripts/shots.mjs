// Renders the screenshots used by the README and the site, light and dark,
// from a copy of the demo project with a few comments seeded in.
//
//   node site/scripts/shots.mjs
//
// Needs a Chrome-based browser, like `taste shot`. Writes site/public/shots/*.webp.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../../src/core/chrome.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.join(root, 'site/public/shots');
const port = 4617;
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-shots-'));
fs.cpSync(path.join(root, 'examples/demo'), project, { recursive: true, filter: (src) => !src.includes(`${path.sep}.cache`) });
const taste = (...args) => spawnSync(process.execPath, [path.join(root, 'bin/taste.js'), ...args, '--project', project], { encoding: 'utf8' });
taste('add', 'note', 'app', 'Dispatch reads this from across the room. Times first.');

const server = spawn(process.execPath, [path.join(root, 'bin/taste.js'), 'serve', '--project', project, '--port', String(port), '--strict-port'], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  if (await fetch(`${base}/api/ping`).then((r) => r.ok, () => false)) break;
  await sleep(200);
}

// Runs in the canvas: its own modules, driven the way a person would.
const HELPERS = `
  window.T = {
    store: await import('/ui/js/store.js'),
    view: await import('/ui/js/canvas/view.js'),
    frames: await import('/ui/js/canvas/frames.js'),
    edit: await import('/ui/js/canvas/edit.js'),
    review: await import('/ui/js/panels/review.js'),
    side: await import('/ui/js/panels/sidebar.js'),
    theme: await import('/ui/js/canvas/theme.js'),
    api: await import('/ui/js/api.js'),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    async ready(id) {
      for (let i = 0; i < 60 && !T.frames.isReady(id); i++) await T.sleep(100);
    },
    async focus(id) {
      T.store.select([id]);
      T.view.fitSelection();
      await T.sleep(300);
      await T.ready(id);
    },
    async pick(id, selector, tag = 'div') {
      await T.focus(id);
      return T.frames.pickNode(id, { anchor: { selector, tag } });
    },
    async comment(id, selector, tag, body) {
      const r = await T.pick(id, selector, tag);
      return T.api.api('POST', '/api/comments', { item: id, anchor: { ...r.anchor, rect: r.rect }, body });
    },
  };
  // Each scene starts in the base theme: a theme chosen in an earlier scene is remembered by the canvas.
  T.theme.setTheme(null);
  1
`;

const COMMENTS = `
  const a = await T.comment('app/01-departures.html', '.head .btn', 'button', 'Too loud next to the title. Try the secondary style.');
  const b = await T.comment('app/01-departures.html', '.stats .stat:nth-child(2)', 'div', 'This is the number dispatch acts on. Make it stand out.');
  await T.comment('app/02-berth-settings.html', '#draft', 'input', 'Show the unit outside the field.');
  await T.comment('app/03-departures-phone.html', '.rows .row:nth-child(2)', 'div', 'Flag rows without a pilot.');
  return [a.id, b.id];
`;

const SCENES = {
  canvas: `
    T.store.setPage('app');
    await T.focus('app/01-departures.html');
    T.store.select([]);
    T.store.setPanel('comments');
    await T.sleep(1800);
  `,
  edit: `
    T.store.setPage('app');
    const r = await T.pick('app/01-departures.html', '.stats .stat:nth-child(2)');
    T.edit.setElement('app/01-departures.html', r);
    T.store.setPanel('inspect');
    await T.sleep(1500);
  `,
  review: `
    T.store.setPage('app');
    T.store.select([]);
    T.view.fitAll();
    T.review.startReview();
    await T.sleep(1800);
  `,
  tokens: `
    T.store.setPage('app');
    await T.focus('app/01-departures.html');
    T.store.select([]);
    T.side.setSide('tokens');
    if (matchMedia('(prefers-color-scheme: dark)').matches) T.theme.setTheme('[data-theme="dark"]');
    await T.sleep(600);
    [...document.querySelectorAll('.tk-row')].find((r) => r.querySelector('.tk-name').textContent === 'accent')?.click();
    await T.sleep(1200);
  `,
  moodboard: `
    T.store.setPage('moodboard');
    T.store.select([]);
    T.view.fitAll();
    T.store.setPanel('comments');
    await T.sleep(1500);
  `,
};

const browser = await launch();
try {
  fs.mkdirSync(out, { recursive: true });
  const page = await browser.newPage({ width: 1440, height: 900 });
  let seeded = false;
  for (const scheme of ['light', 'dark']) {
    await page.colorScheme(scheme);
    for (const [name, script] of Object.entries(SCENES)) {
      await page.goto(`${base}/`, { settle: 800 });
      await page.eval(`(async () => { ${HELPERS} })()`);
      if (!seeded) {
        const [, addressed] = await page.eval(`(async () => { ${COMMENTS} })()`);
        taste('address', addressed, 'Raised it to the warning colour and made the whole stat a link to the waiting list.');
        await page.goto(`${base}/`, { settle: 800 });
        await page.eval(`(async () => { ${HELPERS} })()`);
        seeded = true;
      }
      await page.eval(`(async () => { ${script} })()`);
      const shot = await page.screenshot({ format: 'webp', quality: 90, scale: 2 });
      fs.writeFileSync(path.join(out, `${name}-${scheme}.webp`), shot.data);
      console.log(`${name}-${scheme}.webp`);
    }
  }
  await page.close();
} finally {
  await browser.close?.();
  server.kill();
  fs.rmSync(project, { recursive: true, force: true });
}
