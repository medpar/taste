import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { HOME } from './project.js';
import { TasteError, exists, mkdirp, sleep } from './util.js';

/** Finishes the page's running CSS animations and transitions; endless ones are left alone. */
const FINISH = `(() => {
  for (const a of document.getAnimations ? document.getAnimations() : []) {
    try { if (a.effect && a.effect.getComputedTiming().iterations !== Infinity) a.finish(); } catch {}
  }
  return 1;
})()`;

/**
 * A small Chrome DevTools Protocol client. It drives the Chrome that is
 * already installed, over Node's built-in WebSocket, so screenshots cost no
 * dependency and no browser download.
 */

const CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Arc.app/Contents/MacOS/Arc',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

let cachedChromeKey = null;
let cachedChromePath = null;

export function findChrome() {
  const env = process.env.TASTE_CHROME || '';
  if (cachedChromeKey === env) return cachedChromePath;
  cachedChromeKey = env;
  if (env) cachedChromePath = exists(env) ? env : null;
  else cachedChromePath = CANDIDATES.concat(CANDIDATES.slice(0, 5).map((p) => path.join(os.homedir(), p))).find(exists) || null;
  return cachedChromePath;
}

/** Every Chrome this process started and that still runs. None outlives it, however the process ends. */
const started = new Set();
process.on('exit', () => {
  // One that was already asked to leave and is still here is ended.
  for (const proc of started) proc.kill(proc.asked ? 'SIGKILL' : 'SIGTERM');
});

function start(bin, dir, headless) {
  mkdirp(dir);
  const args = [
    headless ? '--headless=new' : '',
    '--remote-debugging-port=0',
    // Nothing is said over this pipe. Chrome quits when it closes, so a server that crashes or is force-quit takes its Chrome along.
    headless ? '--remote-debugging-pipe' : '',
    `--user-data-dir=${dir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--disable-features=Translate,MediaRouter',
    'about:blank',
  ].filter(Boolean);
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', ...(headless ? ['pipe', 'pipe'] : [])] });
  for (const pipe of proc.stdio.slice(3)) pipe.on('error', () => {});
  started.add(proc);
  proc.once('exit', () => started.delete(proc));
  const ready = new Promise((resolve, reject) => {
    let buf = '';
    let matched = false;
    const timer = setTimeout(() => reject(new TasteError('Chrome did not start within 15 seconds.')), 15000);
    proc.stderr.on('data', (d) => {
      if (matched) return;
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) {
        matched = true;
        buf = '';
        clearTimeout(timer);
        resolve(m[1]);
      } else if (buf.length > 65536) {
        buf = buf.slice(-16384);
      }
    });
    proc.on('exit', () => {
      clearTimeout(timer);
      reject(new Error('profile-busy'));
    });
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
  return { proc, ready };
}

/** True when Chrome already holds the profile lock for a live process. */
function profileBusy(dir) {
  try {
    const link = fs.readlinkSync(path.join(dir, 'SingletonLock'));
    const pid = Number(link.split('-').pop());
    if (Number.isInteger(pid) && pid > 0) {
      process.kill(pid, 0);
      return true;
    }
  } catch {}
  return false;
}

/**
 * Launches Chrome. The profile in ~/.taste/chrome is kept between runs, so a
 * site the person signed in to once (`taste login`) stays signed in. When that
 * profile is busy, a throwaway one is used.
 */
export async function launch({ headless = true } = {}) {
  const bin = findChrome();
  if (!bin) throw new TasteError('No Chrome-based browser found. Install Google Chrome, or set TASTE_CHROME to a Chromium binary.');
  const profileDir = path.join(HOME, 'chrome');
  let scratch = null;
  let proc;
  let ready;
  let wsUrl;
  if (profileBusy(profileDir)) {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-chrome-'));
    ({ proc, ready } = start(bin, scratch, headless));
    wsUrl = await ready.catch(() => {
      throw new TasteError('Chrome exited as soon as it started.');
    });
  } else {
    ({ proc, ready } = start(bin, profileDir, headless));
    try {
      wsUrl = await ready;
    } catch (e) {
      if (e.message !== 'profile-busy') throw e;
      scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'taste-chrome-'));
      ({ proc, ready } = start(bin, scratch, headless));
      wsUrl = await ready.catch(() => {
        throw new TasteError('Chrome exited as soon as it started.');
      });
    }
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new TasteError('Could not connect to Chrome.')), { once: true });
  });
  let seq = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (p) msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    } else for (const l of listeners) l(msg);
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) p.reject(new Error('Chrome closed.'));
    pending.clear();
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  async function newPage({ width = 1440, height = 900 } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await Promise.all([s('Page.enable'), s('Runtime.enable'), s('Page.setLifecycleEventsEnabled', { enabled: true })]);
    const size = { width, height };
    const setSize = (w, h) => {
      Object.assign(size, { width: w, height: h });
      return s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    };
    await setSize(width, height);

    const page = {
      setSize,
      /** Emulates the light or dark system appearance. */
      colorScheme: (value) => s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] }),
      /** Navigates and waits until `waitFor` ('networkIdle' or 'load'), then `settle` ms. */
      async goto(url, { settle = 250, timeout = 20000, waitFor = 'networkIdle' } = {}) {
        let loaderId = null;
        let done;
        const idle = new Promise((r) => (done = r));
        const seen = [];
        const check = () => loaderId && seen.some((e) => e.loaderId === loaderId && e.name === waitFor) && done(true);
        const l = (m) => {
          if (m.sessionId !== sessionId || m.method !== 'Page.lifecycleEvent') return;
          seen.push(m.params);
          check();
        };
        listeners.add(l);
        try {
          const nav = await s('Page.navigate', { url });
          if (nav.errorText) throw new TasteError(`Could not open ${url}: ${nav.errorText}`);
          loaderId = nav.loaderId;
          check();
          const timer = setTimeout(() => done(false), timeout);
          await idle;
          clearTimeout(timer);
        } finally {
          listeners.delete(l);
        }
        await page.eval('document.fonts ? document.fonts.ready.then(() => 1) : 1').catch(() => {});
        if (settle) await sleep(settle);
        else await page.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))').catch(() => {});
        // Entrance animations end where the design is: a capture shows that, not a frame halfway through.
        await page.eval(FINISH).catch(() => {});
      },
      async eval(expression) {
        const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      /** The height of the laid-out document, which a full-page capture uses. */
      async contentHeight() {
        const m = await s('Page.getLayoutMetrics');
        return Math.ceil(m.cssContentSize.height);
      },
      /** `clip` ({x, y, width, height}, in CSS pixels of the document) captures one region, such as an element. */
      async screenshot({ fullPage = false, format = 'png', quality, scale = 1, maxHeight = 16000, clip } = {}) {
        const h = fullPage ? Math.min(Math.max(await page.contentHeight(), size.height), maxHeight) : size.height;
        const box = clip || { x: 0, y: 0, width: size.width, height: h };
        const r = await s('Page.captureScreenshot', {
          format,
          ...(quality ? { quality } : {}),
          clip: { ...box, scale },
          captureBeyondViewport: true,
        });
        return { data: Buffer.from(r.data, 'base64'), width: Math.round(box.width), height: Math.round(box.height) };
      },
      /** Prints the page to PDF, each sheet the size its CSS asks for. */
      async pdf() {
        const r = await s('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
        return Buffer.from(r.data, 'base64');
      },
      close: () => send('Target.closeTarget', { targetId }).catch(() => {}),
    };
    return page;
  }

  return {
    newPage,
    process: proc,
    async close() {
      const gone = new Promise((resolve) => (proc.exitCode !== null || proc.signalCode ? resolve() : proc.once('exit', resolve)));
      await send('Browser.close').catch(() => {});
      try {
        ws.close();
      } catch {}
      proc.kill();
      proc.asked = true;
      // Chrome gets a moment to put its profile away; one that will not leave is ended.
      const force = setTimeout(() => proc.kill('SIGKILL'), 3000);
      await gone;
      clearTimeout(force);
      if (scratch) fs.rm(scratch, { recursive: true, force: true }, () => {});
    },
  };
}
