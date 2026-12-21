import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from '../core/chrome.js';
import { TasteError } from '../core/util.js';
import { background, running } from '../server/daemon.js';
import { startServer } from '../server/index.js';
import { startHome } from '../server/home.js';
import { seed } from '../core/home.js';

export const openUrl = (url) => spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open', [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' }).unref();

/** The Mac app, when it is installed. */
export function macApp() {
  if (process.platform !== 'darwin') return null;
  return ['/Applications/Taste.app', path.join(os.homedir(), 'Applications/Taste.app')].find((p) => fs.existsSync(p)) || null;
}

/** How long a canvas started for a window stays up with no window connected to it. */
const IDLE_MS = +process.env.TASTE_IDLE_MS || 30000;

/** `taste serve` and `taste open`. Never resolves while the server runs. */
export async function serve(project, flags) {
  const app = flags.open && !flags.browser ? macApp() : null;
  if (app) {
    // The server starts here, from the terminal, and the app only shows it: started by the app, it would
    // first wait for the person to answer a macOS prompt about the folder the project is in.
    const url = (await running(project.root)) || (await background(project));
    spawn('open', ['-a', app, project.repo], { stdio: 'ignore', detached: true }).unref();
    return `Opened ${project.name} in Taste.app (${url}). Use \`taste open --browser\` for a browser tab instead.`;
  }
  const existing = await running(project.root);
  if (existing) {
    console.log(`TASTE_URL ${existing}`);
    if (flags.open) openUrl(existing);
    return `The canvas is already running at ${existing}`;
  }
  const ctx = await startServer({ project, port: flags.port !== undefined ? +flags.port : 4600, strictPort: !!flags['strict-port'] });
  // The Mac app reads this line to know where to point its window.
  console.log(`TASTE_URL ${ctx.url}`);
  console.log(`${project.name} canvas: ${ctx.url}   (Ctrl+C to stop)`);
  if (flags.open) openUrl(ctx.url);
  const stop = async () => {
    // Closing is polite; leaving is certain. A browser that will not quit must not keep the server alive.
    setTimeout(() => process.exit(0), 4000).unref();
    await ctx.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  if (flags['exit-with-parent']) process.stdin.on('end', stop).resume();
  if (flags['exit-when-idle']) {
    let seen = Date.now();
    setInterval(() => {
      // An agent at work keeps the canvas up, so closing the window does not cut its task short.
      if (ctx.clients.size || ctx.runner?.busy) seen = Date.now();
      else if (Date.now() - seen > IDLE_MS) stop();
    }, Math.min(2000, IDLE_MS));
  }
  await new Promise(() => {});
}

/** Opens a visible Chrome on Taste's own profile, so a sign-in there is reused by captures. */
export async function login(url) {
  if (!url) throw new TasteError('Usage: taste login <url of the app to sign in to>');
  const browser = await launch({ headless: false });
  const page = await browser.newPage();
  await page.goto(url, { settle: 0, timeout: 8000 }).catch(() => {});
  console.log('Sign in in the Chrome window that opened, then close it. Live screens will be captured with that session.');
  await new Promise((r) => browser.process.on('exit', r));
  return 'Session saved.';
}

/** `taste open` outside a project: the Mac app, which opens on your designs, or the dashboard in a browser. */
export async function openHome(flags) {
  const app = flags.browser ? null : macApp();
  if (!app) return home(flags);
  spawn('open', ['-a', app], { stdio: 'ignore', detached: true }).unref();
  return 'No taste folder here, so Taste opened on your designs. Run `taste init` to start one in this project.';
}

/** `taste home`: the dashboard of your designs. `--add <dir>` lists projects it does not know yet. Never resolves. */
export async function home(flags) {
  seed([].concat(flags.add || []).filter((d) => typeof d === 'string'));
  const ctx = await startHome({ port: flags.port !== undefined ? +flags.port : 4650 });
  console.log(`TASTE_URL ${ctx.url}`);
  console.log(`Your designs: ${ctx.url}   (Ctrl+C to stop)`);
  if (!flags['no-open']) openUrl(ctx.url);
  const stop = async () => {
    setTimeout(() => process.exit(0), 2000).unref();
    await ctx.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  if (flags['exit-with-parent']) process.stdin.on('end', stop).resume();
  await new Promise(() => {});
}
