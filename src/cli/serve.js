import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from '../core/chrome.js';
import { TasteError } from '../core/util.js';
import { running } from '../server/daemon.js';
import { startServer } from '../server/index.js';

const openUrl = (url) => spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open', [url], { stdio: 'ignore', detached: true, shell: process.platform === 'win32' }).unref();

/** The Mac app, when it is installed. */
export function macApp() {
  if (process.platform !== 'darwin') return null;
  return ['/Applications/Taste.app', path.join(os.homedir(), 'Applications/Taste.app')].find((p) => fs.existsSync(p)) || null;
}

/** `taste serve` and `taste open`. Never resolves while the server runs. */
export async function serve(project, flags) {
  const app = flags.open && !flags.browser ? macApp() : null;
  if (app) {
    spawn('open', ['-a', app, project.repo], { stdio: 'ignore', detached: true }).unref();
    return `Opened ${project.name} in Taste.app. Use \`taste open --browser\` for a browser tab instead.`;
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
    setTimeout(() => process.exit(0), 2000).unref();
    await ctx.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  if (flags['exit-with-parent']) process.stdin.on('end', stop).resume();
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
