import { findChrome } from '../core/chrome.js';
import { liveTarget } from '../core/project.js';
import { sha1, sleep } from '../core/util.js';
import { followed } from './sources.js';

const CHECK_MS = +process.env.TASTE_CHECK_MS || 60000; // how often a site is asked whether it is a new version
const STALE_MS = 15 * 60000; // a screen older than this is captured again anyway: its content may have changed
const RETRY_MS = 5 * 60000; // and one that failed waits this long
const FIRST_MS = 800; // after a canvas opens, so its first screens come first

/**
 * What tells one deployed version of a site from the next, read from one of
 * its pages: the scripts and styles it loads, whose names carry a hash, and
 * the build it says it is. Text that differs on every load is left out.
 */
export function siteMark(html) {
  const parts = new Set();
  for (const m of html.matchAll(/\b(?:src|href)=["']([^"']+\.(?:m?js|css)(?:\?[^"']*)?)["']/gi)) parts.add(m[1]);
  if (html.includes('/_next/')) for (const m of html.matchAll(/\\?"(?:b|buildId)\\?":\\?"([\w-]{8,64})\\?"/g)) parts.add(m[1]);
  for (const m of html.matchAll(/sentry-release=([\w.-]+)/g)) parts.add(m[1]);
  return sha1([...parts].sort().join('\n')).slice(0, 16);
}

async function askSite(url) {
  try {
    const r = await fetch(url, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(10000) });
    return r.status < 500 ? siteMark(await r.text()) : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the live screens of a deployed site current while a canvas is open:
 * once a minute it asks the site whether it is a new version, with one small
 * request, and captures its screens again when it is. The rest are captured
 * again every quarter of an hour. Apps on this computer are left alone (they
 * change with every keystroke) unless taste.json says `"auto": true`.
 */
export class Follow {
  constructor(ctx) {
    this.ctx = ctx;
    this.busy = false;
    this.timer = null;
  }

  start() {
    this.timer = setInterval(() => this.tick(), CHECK_MS);
    this.timer.unref?.();
  }
  stop() {
    clearInterval(this.timer);
    clearTimeout(this.first);
  }

  /** A canvas opened, or a live screen was added. */
  soon() {
    if (!this.timer) return;
    clearTimeout(this.first);
    this.first = setTimeout(() => this.tick(), FIRST_MS);
    this.first.unref?.();
  }

  covers(item) {
    try {
      return !!this.timer && followed(this.ctx.project, liveTarget(this.ctx.project, item).origin);
    } catch {
      return false;
    }
  }

  async tick() {
    const { ctx } = this;
    if (this.busy) return void (this.again = true);
    if (!ctx.clients.size || ctx.live.running || ctx.live.signing || !findChrome()) return;
    this.busy = true;
    try {
      const state = ctx.live.read();
      const marks = { ...state.$sites };
      const byOrigin = new Map();
      for (const it of ctx.live.items()) {
        if (!this.covers(it)) continue;
        const { origin, path } = liveTarget(ctx.project, it);
        if (!byOrigin.has(origin)) byOrigin.set(origin, { path, items: [] });
        byOrigin.get(origin).items.push(it);
      }
      if (!byOrigin.size) return;
      const due = [];
      let reached = 0;
      await Promise.all(
        [...byOrigin].map(async ([origin, { path, items }]) => {
          const mark = await askSite(origin + path);
          if (!mark) return; // offline, or the site is down: the last pictures stay
          reached++;
          let moved = false;
          if (mark !== marks[origin]) {
            // Two answers that disagree are a deploy half way through, or a site that never says the same twice.
            await sleep(1500);
            moved = (await askSite(origin + path)) === mark;
            if (moved) marks[origin] = mark;
          }
          const now = Date.now();
          for (const it of items) {
            const s = state[it.id];
            const t = liveTarget(ctx.project, it);
            const old = !s?.at || now - s.at > STALE_MS || s.url !== t.origin + t.path || s.w !== it.w;
            if (moved || (old && now - (s?.tried || 0) > (s?.signIn ? STALE_MS : RETRY_MS))) due.push(it.id);
          }
        }),
      );
      if (due.length && ctx.clients.size) await ctx.live.sync({ ids: due, auto: true });
      if (reached) {
        ctx.live.checkedAt = Date.now();
        ctx.live.write({ $sites: marks, $checked: ctx.live.checkedAt });
        ctx.live.announce();
      }
    } catch (e) {
      if (!ctx.opts.quiet) console.error(`live screens: ${e.message}`);
    } finally {
      this.busy = false;
      if (this.again) this.soon();
      this.again = false;
    }
  }
}
