import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

/** How long a canvas started for a window stays up with no window connected to it. */
const IDLE_MS = +process.env.TASTE_IDLE_MS || 30000;

/**
 * Starts the canvas server on its own, apart from this command, and answers with its URL.
 * It leaves by itself once no window has been connected for a while.
 */
async function background(project) {
  const cli = fileURLToPath(new URL('../../bin/taste.js', import.meta.url));
  spawn(process.execPath, [cli, 'serve', '--project', project.repo, '--port', '0', '--exit-when-idle'], { stdio: 'ignore', detached: true, cwd: project.repo }).unref();
  for (let waited = 0; waited < 10000; waited += 100) {
    await new Promise((r) => setTimeout(r, 100));
    const url = await running(project.root);
    if (url) return url;
  }
  throw new TasteError('The canvas server did not start. Run `taste serve` to see why.');
}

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
      if (ctx.clients.size) seen = Date.now();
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
