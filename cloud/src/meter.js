/**
 * What the people on a room's links use of the relay in a day (UTC, as
 * Cloudflare counts), and where it stops. The free plan's daily limits are
 * for the whole account: without this, one link in the wrong hands, or one
 * browser stuck in a loop, could use them up and take every project down.
 * Past any of these the links rest until the next day; the owner's Taste,
 * which has its own key, is never stopped.
 */

export const DAY = { requests: 30_000, read: 1_000_000, written: 20_000 };
const MESSAGES = 20; // Cloudflare bills this many socket messages as one request
const STEP = 0.01; // what is counted at a time: this part of a limit

const today = (now) => Math.floor(now / 86400e3);

/** The limits of a relay that set its own, as `DAY_REQUESTS`, `DAY_ROWS_READ` and `DAY_ROWS_WRITTEN`. */
export const limitsOf = (env = {}) => ({
  requests: +env.DAY_REQUESTS || DAY.requests,
  read: +env.DAY_ROWS_READ || DAY.read,
  written: +env.DAY_ROWS_WRITTEN || DAY.written,
});

/**
 * Counts in steps, by chance: using a tenth of a step counts a whole one, one
 * time in ten. So it is right on average, is stored about a hundred times a
 * day at most, and has nothing to lose when the room sleeps. A total kept in
 * memory would be forgotten each time, by whoever comes back often for a
 * little, and a timer to store it would keep the room awake, which is billed.
 */
export class Meter {
  /** `load()` gives back what `save(spent)` kept. */
  constructor({ load, save, limits = DAY, now = Date.now, random = Math.random }) {
    Object.assign(this, { load, save, limits, now, random });
    this.spent = null;
  }

  day() {
    const day = today(this.now());
    if (!this.spent) this.spent = this.load() || { day };
    if (this.spent.day !== day) this.spent = { day };
    return this.spent;
  }

  add({ requests = 0, messages = 0, read = 0, written = 0 }) {
    const s = this.day();
    let counted = false;
    for (const [k, used] of Object.entries({ requests: requests + messages / MESSAGES, read, written })) {
      const step = this.limits[k] * STEP;
      const steps = Math.floor(used / step + this.random());
      if (!steps) continue;
      s[k] = (s[k] || 0) + steps * step;
      counted = true;
    }
    if (counted) this.save(s);
  }

  /** Whether today's part is used up. */
  get over() {
    const s = this.day();
    return Object.keys(this.limits).some((k) => (s[k] || 0) >= this.limits[k]);
  }

  /** Seconds until the next day. */
  get wait() {
    return Math.ceil(((today(this.now()) + 1) * 86400e3 - this.now()) / 1000);
  }
}

/** How fast one socket may talk: `rate` messages a second, with `burst` saved up. */
export class Pace {
  constructor(rate = 60, burst = 300, now = Date.now) {
    Object.assign(this, { rate, burst, now });
    this.left = burst;
    this.at = now();
  }
  take() {
    const t = this.now();
    this.left = Math.min(this.burst, this.left + ((t - this.at) * this.rate) / 1000);
    this.at = t;
    if (this.left < 1) return false;
    this.left--;
    return true;
  }
}
