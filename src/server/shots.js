import fs from 'node:fs';
import path from 'node:path';
import { SIG, signature } from '../core/capture.js';
import { findChrome, launch } from '../core/chrome.js';
import { patchLayout } from '../core/layout.js';
import { liveTarget } from '../core/project.js';
import { tokensVersion } from '../core/tokens/store.js';
import { TasteError, mtime, readJSON, sha1, writeFile, writeJSON } from '../core/util.js';
import { pagesOf, syncFile } from './state.js';

// Sharp enough to stand in for a live screen until it loads, at the zooms where screens go live.
const THUMB_WIDTH = 1200;
const IDLE_MS = 25000;

/**
 * Keeps a thumbnail of every artboard, so the canvas can show sixty screens
 * without sixty live documents. One headless Chrome is started when there is
 * work and closed when there is none.
 */
export class Shooter {
  constructor(ctx) {
    this.ctx = ctx;
    this.queue = [];
    this.busy = false;
    this.browser = null;
    this.timer = null;
    this.enabled = !ctx.opts.noShots && !!findChrome();
  }

  dir() {
    return path.join(this.ctx.project.root, '.cache', 'shots');
  }
  file(id, kind = 'thumb') {
    return path.join(this.dir(), kind === 'thumb' ? `${id}.webp` : `${id}.${kind}`);
  }
  version(id) {
    return mtime(this.file(id)) || null;
  }

  items() {
    return pagesOf(this.ctx.project).flatMap((p) => p.items);
  }

  /** Queues a thumbnail for every draft whose file, kit or tokens changed since its last one. */
  refresh() {
    if (!this.enabled) return;
    const project = this.ctx.project;
    const tokens = tokensVersion(project);
    for (const it of this.items()) {
      if (it.kind !== 'html' && it.kind !== 'jsx' && it.kind !== 'live') continue;
      const v = this.version(it.id);
      if (!v || (it.kind !== 'live' && v < Math.max(it.mtime, tokens))) this.request(it.id);
    }
  }

  request(id) {
    if (!this.enabled || this.queue.includes(id)) return;
    this.queue.push(id);
    this.pump();
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.timer);
    const worker = async () => {
      let byId = null;
      while (this.queue.length) {
        const id = this.queue.shift();
        byId ||= new Map(this.items().map((i) => [i.id, i]));
        let item = byId.get(id);
        if (!item) {
          // A newly added screen may have arrived after the batch started.
          byId = new Map(this.items().map((i) => [i.id, i]));
          item = byId.get(id);
        }
        if (!item) continue;
        try {
          await this.shoot(item);
        } catch (e) {
          if (!this.ctx.opts.quiet) console.error(`thumbnail ${id}: ${e.message}`);
          if (/Chrome/.test(e.message)) this.queue.length = 0;
        }
      }
    };
    try {
      // Three tabs at a time: a page of forty screens fills in quickly without flooding the app behind it.
      await Promise.all([worker(), worker(), worker()]);
    } finally {
      this.busy = false;
      this.scheduleClose();
    }
  }

  scheduleClose() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), IDLE_MS);
    this.timer.unref?.();
  }

  async close() {
    const b = this.browser;
    this.browser = null;
    if (b) await (await b).close().catch(() => {});
  }

  getBrowser() {
    clearTimeout(this.timer);
    if (!this.browser) {
      this.browser = launch();
      this.browser.catch(() => (this.browser = null));
    }
    return this.browser;
  }

  urlOf(item) {
    if (item.kind === 'live') {
      const t = liveTarget(this.ctx.project, item);
      return t.origin + t.path;
    }
    return `http://127.0.0.1:${this.ctx.port}/frame/${encodeURI(item.id)}`;
  }

  /** Opens an item in a page sized like its artboard. The caller closes the page. */
  async open(item) {
    const vp = this.ctx.project.config.viewport;
    const browser = await this.getBrowser();
    const page = await browser.newPage({ width: item.w || vp.width, height: item.height || (item.kind === 'live' ? item.h : 0) || vp.height });
    try {
      await page.goto(this.urlOf(item), { settle: item.wait ?? (item.kind === 'live' ? 400 : 120) });
    } catch (e) {
      await page.close();
      throw e;
    }
    return page;
  }

  /** Thumbnail of one item. For a draft it also records the content height in the layout. */
  async shoot(item) {
    if (item.kind === 'live') await this.ctx.sources.ensure(item);
    const page = await this.open(item);
    try {
      const fullPage = item.kind !== 'live' || item.fullPage;
      const shot = await page.screenshot({ fullPage, format: 'webp', quality: 82, scale: Math.min(1, THUMB_WIDTH / (item.w || 1440)) });
      writeFile(this.file(item.id), shot.data);
      if (fullPage && Math.abs((item.h || 0) - shot.height) > 1) patchLayout(this.ctx.project, item.page, { [item.file]: { h: shot.height } });
      this.ctx.emit({ type: 'shot', id: item.id, v: this.version(item.id), h: shot.height });
    } finally {
      await page.close();
    }
  }

  /**
   * A full-resolution PNG for an agent to look at, or of one element of the
   * screen when `selector` is given. Returns its path.
   */
  async full(item, { scale = 1, selector, format = 'png', fit } = {}) {
    const page = await this.open(item);
    try {
      let clip;
      if (selector) {
        clip = await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: Math.max(1, r.width), height: Math.max(1, r.height) }; })()`);
        if (!clip) throw new TasteError(`No element matches "${selector}" in ${item.id}.`);
      }
      // A size to fit ("512w", "720p") becomes a scale once the box is known.
      if (fit) {
        const [w, h] = clip ? [clip.width, clip.height] : await page.eval('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
        scale = fit.unit === 'w' ? fit.n / w : fit.unit === 'h' ? fit.n / h : fit.n / Math.min(w, h);
      }
      const ext = format === 'jpg' || format === 'jpeg' ? 'jpg' : format === 'webp' ? 'webp' : 'png';
      const shot = await page.screenshot({ fullPage: item.kind !== 'live' || item.fullPage, format: ext === 'jpg' ? 'jpeg' : ext, quality: ext === 'png' ? undefined : 92, scale, clip });
      const file = this.file(selector ? `${item.id}~${sha1(selector).slice(0, 8)}` : item.id, ext);
      writeFile(file, shot.data);
      return { path: file, width: Math.round(shot.width * scale), height: Math.round(shot.height * scale), scale };
    } finally {
      await page.close();
      this.scheduleClose();
    }
  }

  /** Runs an expression in a fresh render of an item and returns its value. */
  async evaluate(item, expression) {
    if (item.kind === 'live') await this.ctx.sources.ensure(item);
    const page = await this.open(item);
    try {
      return await page.eval(expression);
    } finally {
      await page.close();
      this.scheduleClose();
    }
  }

  /** One PDF of several screens, a sheet each at its own size, made from PNG captures at `scale`. */
  async pdf(list, { scale = 2 } = {}) {
    const shots = [];
    for (const item of list) shots.push({ item, ...(await this.full(item, { scale })) });
    const sheets = shots
      .map((s, i) => `<style>@page p${i} { size: ${s.width / scale}px ${s.height / scale}px; margin: 0 }</style><div style="page: p${i}; width: ${s.width / scale}px; height: ${s.height / scale}px; break-after: page"><img src="/shot/${encodeURI(path.relative(this.dir(), s.path))}" style="display:block;width:100%;height:100%"></div>`)
      .join('');
    const file = path.join(this.dir(), 'print.html');
    writeFile(file, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style>${sheets}`);
    const browser = await this.getBrowser();
    const page = await browser.newPage({ width: 1200, height: 900 });
    try {
      await page.goto(`http://127.0.0.1:${this.ctx.port}/shot/print.html?v=${Date.now()}`, { settle: 100 });
      return await page.pdf();
    } finally {
      await page.close();
      this.scheduleClose();
    }
  }

  /**
   * Captures the live screens again and says which ones changed since the
   * last sync. The previous thumbnail is kept next to the new one.
   */
  async sync({ page: onlyPage, ids } = {}) {
    if (!findChrome()) throw new TasteError('Sync needs a Chrome-based browser to capture screens. Install Google Chrome, or set TASTE_CHROME.');
    const project = this.ctx.project;
    this.ctx.sources.recheck();
    const state = readJSON(syncFile(project), {}) || {};
    const run = Date.now();
    const live = this.items().filter((i) => i.kind === 'live' && (!onlyPage || i.page === onlyPage) && (!ids || ids.includes(i.id)));
    const one = async (item) => {
      try {
        await this.ctx.sources.ensure(item);
        const page = await this.open(item);
        let sig;
        let shot;
        try {
          sig = await signature(page);
          shot = await page.screenshot({ fullPage: item.fullPage, format: 'webp', quality: 82, scale: Math.min(1, THUMB_WIDTH / (item.w || 1440)) });
        } finally {
          await page.close();
        }
        const prev = state[item.id];
        const changed = !!prev && String(prev.sig).startsWith(SIG) && prev.sig !== sig;
        if (changed && fs.existsSync(this.file(item.id))) fs.copyFileSync(this.file(item.id), this.file(item.id, 'prev.webp'));
        writeFile(this.file(item.id), shot.data);
        if (item.fullPage && Math.abs((item.h || 0) - shot.height) > 1) patchLayout(project, item.page, { [item.file]: { h: shot.height } });
        state[item.id] = { sig, at: run, run, changed };
        return { id: item.id, status: !prev ? 'new' : changed ? 'changed' : 'same' };
      } catch (e) {
        return { id: item.id, status: 'error', error: e.message };
      }
    };
    // The first screen alone, so a source that has to start is started once; the rest four at a time.
    const results = new Array(live.length);
    let next = 0;
    const worker = async () => {
      while (next < live.length) {
        const i = next++;
        results[i] = await one(live[i]);
      }
    };
    if (live.length) results[next] = await one(live[next++]);
    await Promise.all([worker(), worker(), worker(), worker()]);
    state.$run = run;
    writeJSON(syncFile(project), state);
    this.scheduleClose();
    this.ctx.emit({ type: 'change' });
    return results;
  }
}
