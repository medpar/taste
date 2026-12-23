import fs from 'node:fs';
import path from 'node:path';
import { SIG, differences, marks, moves, settled, signature } from '../core/capture.js';
import { findChrome } from '../core/chrome.js';
import { recordHeights } from '../core/layout.js';
import { liveTarget } from '../core/project.js';
import { isSignIn, signInWindow, signedIn } from '../core/signins.js';
import { TasteError, mtime, readJSON, writeFile, writeJSON } from '../core/util.js';
import { hideFor } from './sources.js';
import { syncFile } from './state.js';

const TABS = 4;

/**
 * The live screens: captures them again and says which ones changed, keeps
 * the session of an app the person signed in to, and opens the window where
 * they sign in. `follow.js` decides when a capture is due; the Sync button
 * and `taste sync` ask for one.
 */
export class Live {
  constructor(ctx) {
    this.ctx = ctx;
    this.running = null; // the capture under way
    this.signing = null; // the origin whose sign-in window is open
    this.jars = new Map(); // origin -> {at, value}: the Cookie header of a session
  }

  /** What the canvas shows about it: `{syncing, checkedAt, signingIn}`. */
  status() {
    return { syncing: !!this.running, checkedAt: this.checkedAt || this.read().$checked || null, signingIn: this.signing };
  }
  announce() {
    this.ctx.emit({ type: 'live', live: this.status() });
  }

  read() {
    return readJSON(syncFile(this.ctx.project), {}) || {};
  }
  /** Writes over what is there now, screen by screen: a canvas closed half way through a run keeps what it had. */
  write(patch) {
    const file = syncFile(this.ctx.project);
    writeJSON(file, { ...(readJSON(file, {}) || {}), ...patch });
  }

  items() {
    return this.ctx.shooter.items().filter((i) => i.kind === 'live');
  }

  /**
   * Captures live screens again: those of `page`, those named by `ids`, or
   * all. `auto` is a run nobody asked for: it starts no app and does not
   * clear the marks of what changed. One run at a time.
   */
  async sync({ page, ids, auto = false } = {}) {
    if (!findChrome()) throw new TasteError('Sync needs a Chrome-based browser to capture screens. Install Google Chrome, or set TASTE_CHROME.');
    if (this.signing) throw new TasteError('Finish signing in first: close the Chrome window that opened.');
    while (this.running) await this.running.catch(() => {});
    const list = this.items().filter((i) => (!page || i.page === page) && (!ids || ids.includes(i.id)));
    this.running = this.capture(list, auto);
    this.announce();
    try {
      return await this.running;
    } finally {
      this.running = null;
      this.announce();
    }
  }

  async capture(list, auto) {
    const { ctx } = this;
    const run = Date.now();
    const before = this.read();
    const heights = new Map(); // page -> {file: height}
    const frames = []; // those on show load again: the app they come from is not what it was
    if (!auto) ctx.sources.recheck();
    const one = async (item) => {
      try {
        const r = await this.shoot(item, before[item.id]);
        this.write({ [item.id]: r.state });
        if (r.height && Math.abs((item.h || 0) - r.height) > 1) heights.set(item.page, { ...heights.get(item.page), [item.file]: r.height });
        if (r.reload) frames.push(item.id);
        return { id: item.id, status: r.status, ...(r.error ? { error: r.error } : {}) };
      } catch (e) {
        this.write({ [item.id]: { ...before[item.id], error: e.message, tried: Date.now() } });
        return { id: item.id, status: 'error', error: e.message };
      }
    };
    // The first screen alone, so a source that has to start is started once; the rest four at a time.
    const results = new Array(list.length);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        results[i] = await one(list[i]);
      }
    };
    if (list.length) results[next] = await one(list[next++]);
    await Promise.all(Array.from({ length: TABS }, worker));
    for (const [page, p] of heights) recordHeights(ctx.project, page, p);
    if (!auto) this.write({ $run: run });
    ctx.shooter.scheduleClose();
    ctx.emit({ type: 'change', ...(frames.length ? { frames } : {}) });
    return results;
  }

  /** One screen: its picture, and whether it is still the screen of last time. */
  async shoot(item, prev) {
    const { ctx } = this;
    const { shooter } = ctx;
    await ctx.sources.ensure(item);
    const target = liveTarget(ctx.project, item);
    const { origin } = target;
    const url = origin + target.path;
    const slot = await shooter.openSlot(item);
    let broken = false;
    try {
      const at = new URL(await slot.page.eval('location.href'));
      const away = at.pathname !== new URL(url).pathname && isSignIn(at.pathname);
      if (away && signedIn(origin) && (await shooter.getBrowser()).scratch) throw new TasteError('Another canvas is using the browser you signed in with. Taste tries again soon.');
      const file = shooter.file(item.id);
      // The last good picture says more than a sign-in form, also one taken where the app was before (localhost, say).
      if (away && prev?.at && prev.seen !== false && samePage(prev.url, url) && fs.existsSync(file)) return { status: 'sign-in', error: signInNote(origin), state: { ...prev, signIn: true, tried: Date.now() } };
      if (!away && signedIn(origin)) this.jars.set(origin, { at: Date.now(), value: header(await slot.page.cookies(origin)) });
      const now = await marks(slot.page);
      const sig = signature(now);
      const shot = await shooter.picture(slot.page, item);
      // Comparable with last time only if it is the same address, at the same width, seen by the same person.
      const known = !!prev && String(prev.sig).startsWith(SIG) && prev.url === url && prev.w === item.w && !!prev.seen === !away;
      const changed = known && prev.sig !== sig && !away && (await this.moved(item, slot, now));
      if (!known) this.keepMarks(item, now, []);
      if (changed && fs.existsSync(file)) fs.copyFileSync(file, shooter.file(item.id, 'prev.webp'));
      // A page that only moved gets its new picture too, without a mark.
      if (!known || prev.sig !== sig || !fs.existsSync(file)) {
        writeFile(file, shot.data);
        const v = mtime(file) || Date.now();
        shooter.versions.set(item.id, v);
        ctx.emit({ type: 'shot', id: item.id, v, h: shot.height });
      }
      const when = Date.now();
      const changedAt = changed ? when : prev?.changedAt;
      return {
        status: away ? 'sign-in' : changed ? 'changed' : known ? 'same' : 'new',
        ...(away ? { error: signInNote(origin) } : {}),
        state: { sig, url, w: item.w, at: when, seen: !away, ...(changedAt ? { changedAt } : {}), ...(away ? { signIn: true } : {}) },
        height: item.fullPage && (changed || !known) ? shot.height : 0,
        reload: changed || (!known && !!prev),
      };
    } catch (e) {
      broken = !(e instanceof TasteError);
      throw e;
    } finally {
      await shooter.releasePage(slot, broken);
    }
  }

  marksFile(item) {
    return path.join(this.ctx.project.root, '.cache', 'live', `${item.id}.json`);
  }
  keepMarks(item, now, moving) {
    writeFile(this.marksFile(item), JSON.stringify({ marks: now, moving }));
  }

  /**
   * Whether a screen that differs from last time is a change, or a page that
   * is never twice the same (a hero that plays, a quote picked at random). To
   * tell, the page is loaded again: what differs between the two loads moves
   * by itself, and is left out from then on.
   */
  async moved(item, slot, now) {
    const last = readJSON(this.marksFile(item), null);
    if (!last) return this.keepMarks(item, now, []), true;
    if (!settled(differences(last.marks, now), last.moving).length) return false;
    await this.ctx.shooter.navigate(slot.page, item);
    const moving = [...new Set([...last.moving, ...moves(now, await marks(slot.page))])];
    this.keepMarks(item, now, moving);
    return settled(differences(last.marks, now), moving).length > 0;
  }

  /** The Cookie header for a site the person signed in to, read from Taste's Chrome; null for any other. */
  async session(origin) {
    if (this.signing || !signedIn(origin)) return null;
    const jar = this.jars.get(origin);
    if (jar && Date.now() - jar.at < 30 * 60000) return (await jar.value) || null;
    const value = this.readSession(origin);
    this.jars.set(origin, { at: Date.now(), value });
    return (await value.catch(() => (this.jars.delete(origin), null))) || null;
  }
  async readSession(origin) {
    const { shooter } = this.ctx;
    const slot = await shooter.acquirePage(1200, 900);
    try {
      // A throwaway profile knows nobody: ask again next time.
      if ((await shooter.getBrowser()).scratch) throw new TasteError('The browser is busy.');
      return header(await slot.page.cookies(origin));
    } finally {
      await shooter.releasePage(slot);
      shooter.scheduleClose();
    }
  }

  /**
   * Opens a Chrome window on the app behind a screen, in the profile the
   * captures use, and waits until the person closes it. Then every screen of
   * that app is captured again, as they left it.
   */
  async signIn(origin, path = '/') {
    if (this.signing) throw new TasteError('A sign-in window is already open.');
    if (!findChrome()) throw new TasteError('Signing in needs Google Chrome. Install it, or set TASTE_CHROME.');
    this.signing = origin;
    this.announce();
    try {
      while (this.running) await this.running.catch(() => {});
      // The profile belongs to one Chrome at a time.
      await this.ctx.shooter.close();
      await signInWindow(origin + path);
      // What was drawn meanwhile used a throwaway profile, which knows nobody.
      await this.ctx.shooter.close();
      this.jars.delete(origin);
    } finally {
      this.signing = null;
      this.announce();
    }
    const ids = this.items().filter((i) => liveTarget(this.ctx.project, i).origin === origin).map((i) => i.id);
    return ids.length ? this.sync({ ids, auto: true }) : [];
  }

  /** Markup every live page gets: what taste.json says to hide. */
  head(origin) {
    const css = hideFor(this.ctx.project, origin);
    return css ? `<style data-taste>${css.replace(/</g, '')}</style>` : '';
  }
}

/** An address of the same page, whatever the site. State from an older Taste has no address: its picture was of this file. */
const samePage = (before, now) => !before || new URL(before).pathname === new URL(now).pathname;
const header = (cookies) => cookies.map((c) => `${c.name}=${c.value}`).join('; ');
const signInNote = (origin) => `${new URL(origin).host} asks for a sign-in. Sign in from the canvas, or run: taste login ${origin}`;
