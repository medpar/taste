import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { startServer } from '../src/server/index.js';
import { tempProject } from './helpers.js';

test('serves the player and the frame script with its rules and clicks', async (t) => {
  const project = tempProject(t);
  const ctx = await startServer({ project, port: 0, quiet: true, noShots: true, noWatch: true, ephemeral: true });
  t.after(() => ctx.close());
  const page = await (await fetch(`${ctx.url}/play?s=app/home.html`)).text();
  assert.match(page, /\/ui\/js\/play\/main\.js/);
  const agent = await (await fetch(`${ctx.url}/frame-agent.js`)).text();
  for (const name of ['__tasteLook', '__tasteShaders', '__tastePlace', '__tasteRules', '__tastePlay', '__taste =']) assert.ok(agent.includes(name), name);
  assert.ok(agent.indexOf('__tasteRules') < agent.indexOf('__tastePlay') && agent.indexOf('__tastePlay') < agent.indexOf('window.__taste = true'));
});

test('a button or link named like a screen opens that screen', () => {
  const win = {};
  vm.runInNewContext(fs.readFileSync(new URL('../ui/js/frame/rules.js', import.meta.url), 'utf8'), { window: win });
  const { screenFor } = win.__tasteRules;
  const screens = [
    { id: 'app/01-departures.html', title: 'Departures', page: 'app', w: 1280 },
    { id: 'app/02-berth-settings.html', title: 'Berth settings', page: 'app', w: 1280 },
    { id: 'app/03-departures-phone.html', title: 'Departures, phone', page: 'app', w: 390 },
    { id: 'app/01-departures.v2.html', title: 'Quieter departures', page: 'app', w: 1280, variant: true },
    { id: 'site/01-pricing.html', title: 'Pricing', page: 'site', w: 1440 },
  ];
  const go = (label, here = 'app/01-departures.html') => screenFor(label, screens, here)?.id ?? null;
  assert.equal(go('Berths'), 'app/02-berth-settings.html');
  assert.equal(go('Go to Departures', 'app/02-berth-settings.html'), 'app/01-departures.html');
  assert.equal(go('PRICING'), 'site/01-pricing.html');
  assert.equal(go('pricing.html'), 'site/01-pricing.html');
  // From a phone screen, the phone version wins.
  assert.equal(go('Departures', 'app/03-departures-phone.html'), 'app/03-departures-phone.html');
  // A sentence that merely mentions a screen does not open it, and variations are never targets.
  assert.equal(go('Schedule a departure'), null);
  assert.equal(go('Quieter departures'), null);
  assert.equal(go('Crews'), null);
  assert.equal(go(''), null);
});
