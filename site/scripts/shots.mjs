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

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-shots-'));
// The list of your designs is the scratch one, never the list of whoever runs this.
const env = { ...process.env, TASTE_HOME: path.join(scratch, 'home') };
const copyDemo = (name, title, keep = () => true) => {
  const dir = path.join(scratch, name);
  fs.cpSync(path.join(root, 'examples/demo'), dir, { recursive: true, filter: (src) => !src.includes(`${path.sep}.cache`) && keep(path.relative(path.join(root, 'examples/demo/taste/pages'), src)) });
  const config = path.join(dir, 'taste/taste.json');
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), name: title }, null, 2));
  return dir;
};
const project = copyDemo('tidewater', 'Tidewater');
const taste = (...args) => spawnSync(process.execPath, [path.join(root, 'bin/taste.js'), ...args, '--project', project], { encoding: 'utf8', env });
taste('add', 'note', 'app', 'Dispatch reads this from across the room. Times first.');

// Two more designs for the dashboard: one whose first screen is a form, one that is only a moodboard.
const berth = copyDemo('berth-planner', 'Berth planner', (rel) => !/^app[\\/]0[13]-/.test(rel));
const board = copyDemo('harbour-moodboard', 'Harbour moodboard', (rel) => !/^app\b/.test(rel));
{
  const warm = spawn(process.execPath, [path.join(root, 'bin/taste.js'), 'serve', '--project', berth, '--port', '0'], { stdio: 'ignore', env });
  const thumb = path.join(berth, 'taste/.cache/shots/app/02-berth-settings.html.webp');
  for (let i = 0; i < 150 && !fs.existsSync(thumb); i++) await sleep(200);
  warm.kill();
  const ago = (days) => new Date(Date.now() - days * 864e5);
  for (const [dir, days] of [
    [berth, 2],
    [board, 9],
  ]) {
    for (const f of fs.readdirSync(path.join(dir, 'taste'), { recursive: true })) fs.utimesSync(path.join(dir, 'taste', f), ago(days), ago(days));
  }
  fs.mkdirSync(env.TASTE_HOME, { recursive: true });
  fs.writeFileSync(path.join(env.TASTE_HOME, 'projects.json'), JSON.stringify({ [berth]: { opened: ago(1).toISOString() }, [board]: { opened: ago(6).toISOString() } }));
}

const server = spawn(process.execPath, [path.join(root, 'bin/taste.js'), 'serve', '--project', project, '--port', String(port), '--strict-port'], { stdio: 'ignore', env });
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
  ask: `
    T.store.setPage('app');
    T.view.fitAll();
    T.store.select(['app/01-departures.html']);
    T.store.setPanel('comments');
    (await import('/ui/js/agent/ask.js')).openAsk('Put the late boat first and make it obvious');
    await T.sleep(1500);
  `,
  widths: `
    T.store.setPage('app');
    T.store.select(['app/01-departures.html']);
    (await import('/ui/js/canvas/widths.js')).openWidths('app/01-departures.html');
    await T.sleep(2500);
  `,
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
    // Your designs, as the canvas serves it.
    await page.goto(`${base}/home`, { settle: 1200 });
    const shot = await page.screenshot({ format: 'webp', quality: 90, scale: 2 });
    fs.writeFileSync(path.join(out, `home-${scheme}.webp`), shot.data);
    console.log(`home-${scheme}.webp`);
  }
  await page.close();
} finally {
  await browser.close?.();
  server.kill();
  fs.rmSync(scratch, { recursive: true, force: true });
}
