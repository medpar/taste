import fs from 'node:fs';
import path from 'node:path';
import { SIG, signature } from '../core/capture.js';
import { findChrome, launch } from '../core/chrome.js';
import { patchLayout } from '../core/layout.js';
import { isFrame, liveTarget } from '../core/project.js';
import { tokensVersion } from '../core/tokens/store.js';
import { TasteError, mtime, readJSON, sha1, writeFile, writeJSON } from '../core/util.js';
import { urlOf } from './origins.js';
import { pagesOf, syncFile } from './state.js';

// High enough for crisp Retina thumbnails before live artboards swap in.
const THUMB_WIDTH = 1600;
const IDLE_MS = 25000;
const MAX_POOL = 3;

/**
 * Keeps a thumbnail of every artboard, so the canvas can show sixty screens
 * without sixty live documents. One headless Chrome is started when there is
 * work and closed when there is none; a small pool of pages is reused across
 * renders to avoid Target.createTarget churn.
 */
export class Shooter {
  constructor(ctx) {
    this.ctx = ctx;
    this.queue = [];
    this.queued = new Set();
    this.inFlight = new Set();
    this.requeue = new Set();
    this.busy = false;
    this.browser = null;
    this.pool = []; // idle { page, w, h }
    this.timer = null;
    this.versions = new Map(); // id -> mtime | null
    this.enabled = !ctx.opts.noShots && !!findChrome();
  }

  dir() {
    return path.join(this.ctx.project.root, '.cache', 'shots');
  }
  file(id, kind = 'thumb') {
    return path.join(this.dir(), kind === 'thumb' ? `${id}.webp` : `${id}.${kind}`);
  }
  version(id) {
    if (this.versions.has(id)) return this.versions.get(id);
    const v = mtime(this.file(id)) || null;
    this.versions.set(id, v);
    return v;
  }

  items() {
    return pagesOf(this.ctx.project).flatMap((p) => p.items);
  }

  /** Latest mtime of project-level stylesheets so CSS edits refresh thumbnails too. */
  stylesMtime() {
    const project = this.ctx.project;
    let max = 0;
    for (const s of project.config.styles || []) {
      if (!/^https?:/.test(s)) max = Math.max(max, mtime(path.resolve(project.root, s)));
    }
    return max;
  }

  /** Queues a thumbnail for every draft whose file, styles or tokens changed since its last one. */
  refresh() {
    if (!this.enabled) return;
    this.versions.clear();
    const project = this.ctx.project;
    const shared = Math.max(tokensVersion(project), this.stylesMtime());
    for (const it of this.items()) {
      if (it.kind !== 'html' && it.kind !== 'jsx' && it.kind !== 'live') continue;
      const v = this.version(it.id);
      if (!v || (it.kind !== 'live' && v < Math.max(it.mtime, shared))) this.request(it.id);
    }
  }

  request(id) {
    if (!this.enabled) return;
    if (this.inFlight.has(id)) {
      this.requeue.add(id);
      return;
    }
    if (this.queued.has(id)) return;
    this.queued.add(id);
    this.queue.push(id);
    this.pump();
  }

  async acquirePage(w, h) {
    const entry = this.pool.pop();
    if (entry) {
      if (entry.w !== w || entry.h !== h) {
        await entry.page.setSize(w, h);
        entry.w = w;
        entry.h = h;
      }
      return entry;
    }
    const browser = await this.getBrowser();
    const page = await browser.newPage({ width: w, height: h });
    return { page, w, h };
  }

  async releasePage(entry, broken = false) {
    if (!entry) return;
    if (broken || !this.browser || this.pool.length >= MAX_POOL) {
      await entry.page.close().catch(() => {});
      return;
    }
    this.pool.push(entry);
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.timer);
    let byId = new Map(this.items().map((i) => [i.id, i]));
    const layoutPatches = new Map(); // page -> { [file]: { h } }
    const flushLayouts = () => {
      for (const [page, patch] of layoutPatches) patchLayout(this.ctx.project, page, patch);
      layoutPatches.clear();
    };
    const recordHeight = (item, h) => {
      let p = layoutPatches.get(item.page);
      if (!p) layoutPatches.set(item.page, (p = {}));
      p[item.file] = { h };
    };
    const worker = async () => {
      let slot = null;
      let done = 0;
      try {
        while (this.queue.length) {
          const id = this.queue.shift();
          this.queued.delete(id);
          let item = byId.get(id);
          if (!item) {
            // A newly added screen may have arrived after the batch started.
            byId = new Map(this.items().map((i) => [i.id, i]));
            item = byId.get(id);
          }
          // Only screens have thumbnails: a note or an image shot as a page would cover itself with its raw file.
          if (!item || !isFrame(item.kind)) continue;
          this.inFlight.add(id);
          try {
            slot = await this.shoot(item, slot, recordHeight);
            if (++done % 12 === 0 && layoutPatches.size) flushLayouts();
          } catch (e) {
            if (slot) {
              await this.releasePage(slot, true);
              slot = null;
            }
            if (!this.ctx.opts.quiet) console.error(`thumbnail ${id}: ${e.message}`);
            if (/Chrome/.test(e.message)) {
              this.queue.length = 0;
              this.queued.clear();
            }
          } finally {
            this.inFlight.delete(id);
            if (this.requeue.delete(id) && !this.queued.has(id)) {
              this.queued.add(id);
              this.queue.push(id);
            }
          }
        }
      } finally {
        if (slot) await this.releasePage(slot, false);
      }
    };
    try {
      // Three persistent tabs: a page of sixty screens renders in a fraction of the time.
      const n = Math.min(MAX_POOL, Math.max(1, this.queue.length));
      await Promise.all(Array.from({ length: n }, worker));
    } finally {
      flushLayouts();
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
    this.pool.length = 0;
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
    return `${urlOf(this.ctx.draftsPort)}/frame/${encodeURI(item.id)}`;
  }

  sizeOf(item) {
    const vp = this.ctx.project.config.viewport;
    return { w: item.w || vp.width, h: item.height || (item.kind === 'live' ? item.h : 0) || vp.height };
  }

  /** Navigates a page to `item`, using fast load wait for local drafts and networkIdle for live apps. */
  async navigate(page, item) {
    const live = item.kind === 'live';
    await page.goto(this.urlOf(item), {
      waitFor: live ? 'networkIdle' : 'load',
      settle: item.wait ?? (live ? 400 : 20),
    });
    if (item.kind === 'jsx') {
      // React 18 createRoot commits asynchronously after the module executes; wait briefly for #root children.
      await page.eval(`new Promise((resolve) => {
        const root = document.getElementById('root');
        if (!root || root.childElementCount > 0) return resolve(1);
        const start = performance.now();
        const check = () => {
          if (root.childElementCount > 0 || performance.now() - start > 500) return resolve(1);
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      })`).catch(() => {});
    }
  }

  /** Opens an item in a page sized like its artboard. The caller closes the page. */
  async open(item) {
    const { w, h } = this.sizeOf(item);
    const browser = await this.getBrowser();
    const page = await browser.newPage({ width: w, height: h });
    try {
      await this.navigate(page, item);
    } catch (e) {
      await page.close();
      throw e;
    }
    return page;
  }

  /** Opens an item in a pooled page sized like its artboard. Caller releases with `releasePage`. */
  async openSlot(item, reuse = null) {
    const { w, h } = this.sizeOf(item);
    let slot = reuse;
    if (slot) {
      if (slot.w !== w || slot.h !== h) {
        await slot.page.setSize(w, h);
        slot.w = w;
        slot.h = h;
      }
    } else {
      slot = await this.acquirePage(w, h);
    }
    try {
      await this.navigate(slot.page, item);
    } catch (e) {
      await this.releasePage(slot, true);
      throw e;
    }
    return slot;
  }

  /** Thumbnail of one item. Returns the reused page slot so a worker can shoot the next screen immediately. */
  async shoot(item, reuse = null, onHeight = null) {
    if (item.kind === 'live') await this.ctx.sources.ensure(item);
    const slot = await this.openSlot(item, reuse);
    try {
      const fullPage = item.kind !== 'live' || item.fullPage;
      const shot = await slot.page.screenshot({ fullPage, format: 'webp', quality: 84, scale: Math.min(1, THUMB_WIDTH / (item.w || 1440)) });
      const f = this.file(item.id);
      writeFile(f, shot.data);
      const v = mtime(f) || Date.now();
      this.versions.set(item.id, v);
      if (fullPage && Math.abs((item.h || 0) - shot.height) > 1) {
        if (onHeight) onHeight(item, shot.height);
        else patchLayout(this.ctx.project, item.page, { [item.file]: { h: shot.height } });
      }
      this.ctx.emit({ type: 'shot', id: item.id, v, h: shot.height });
      return slot;
    } catch (e) {
      await this.releasePage(slot, true);
      throw e;
    }
  }

  /**
   * A full-resolution PNG for an agent to look at, or of one element of the
   * screen when `selector` is given. Returns its path.
   */
  async full(item, { scale = 1, selector, format = 'png', fit } = {}) {
    const slot = await this.openSlot(item);
    let broken = false;
    try {
      const page = slot.page;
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
    } catch (e) {
      if (!(e instanceof TasteError)) broken = true;
      throw e;
    } finally {
      await this.releasePage(slot, broken);
      this.scheduleClose();
    }
  }

  /** Runs an expression in a pooled render of an item and returns its value. */
  async evaluate(item, expression) {
    if (item.kind === 'live') await this.ctx.sources.ensure(item);
    const slot = await this.openSlot(item);
    let broken = false;
    try {
      return await slot.page.eval(expression);
    } catch (e) {
      broken = true;
      throw e;
    } finally {
      await this.releasePage(slot, broken);
      this.scheduleClose();
    }
  }

  /** One PDF of several screens, a sheet each at its own size, made from PNG captures at `scale`. */
  async pdf(list, { scale = 2 } = {}) {
    const shots = new Array(list.length);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        shots[i] = { item: list[i], ...(await this.full(list[i], { scale })) };
      }
    };
    await Promise.all(Array.from({ length: Math.min(MAX_POOL, list.length) }, worker));
    const sheets = shots
      .map((s, i) => `<style>@page p${i} { size: ${s.width / scale}px ${s.height / scale}px; margin: 0 }</style><div style="page: p${i}; width: ${s.width / scale}px; height: ${s.height / scale}px; break-after: page"><img src="/shot/${encodeURI(path.relative(this.dir(), s.path))}" style="display:block;width:100%;height:100%"></div>`)
      .join('');
    const tmpName = `print-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`;
    const file = path.join(this.dir(), tmpName);
    writeFile(file, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style>${sheets}`);
    const slot = await this.acquirePage(1200, 900);
    let broken = false;
    try {
      await slot.page.goto(`${urlOf(this.ctx.draftsPort)}/shot/${tmpName}`, { waitFor: 'load', settle: 60 });
      return await slot.page.pdf();
    } catch (e) {
      broken = true;
      throw e;
    } finally {
      fs.rmSync(file, { force: true });
      await this.releasePage(slot, broken);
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
    const layoutPatches = new Map();
    const one = async (item) => {
      try {
        await this.ctx.sources.ensure(item);
        const slot = await this.openSlot(item);
        let sig;
        let shot;
        let broken = false;
        try {
          sig = await signature(slot.page);
          shot = await slot.page.screenshot({ fullPage: item.fullPage, format: 'webp', quality: 84, scale: Math.min(1, THUMB_WIDTH / (item.w || 1440)) });
        } catch (e) {
          broken = true;
          throw e;
        } finally {
          await this.releasePage(slot, broken);
        }
        const prev = state[item.id];
        const changed = !!prev && String(prev.sig).startsWith(SIG) && prev.sig !== sig;
        const f = this.file(item.id);
        if (changed && fs.existsSync(f)) fs.copyFileSync(f, this.file(item.id, 'prev.webp'));
        writeFile(f, shot.data);
        this.versions.set(item.id, mtime(f) || Date.now());
        if (item.fullPage && Math.abs((item.h || 0) - shot.height) > 1) {
          let p = layoutPatches.get(item.page);
          if (!p) layoutPatches.set(item.page, (p = {}));
          p[item.file] = { h: shot.height };
        }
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
    for (const [page, patch] of layoutPatches) patchLayout(project, page, patch);
    state.$run = run;
    writeJSON(syncFile(project), state);
    this.scheduleClose();
    this.ctx.emit({ type: 'change' });
    return results;
  }
}
