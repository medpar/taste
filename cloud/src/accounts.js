import { DurableObject } from 'cloudflare:workers';

/**
 * Everyone who signed in to this relay, in one place: their name, colour and
 * picture, their sessions (a hash of each, never the token), and the shared
 * projects each one owns or was invited to, so Your designs can list them on
 * any computer. One instance, named "accounts".
 */

export const COLORS = ['#e5484d', '#f76b15', '#ffb224', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];
const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const random = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => ALNUM[b % ALNUM.length]).join('');
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const hashOf = async (token) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token))));
const clean = (s, n = 40) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const DAY = 86400e3;
// A session no one used for this long signs out by itself.
const IDLE = 180 * DAY;

/** "ana.lopez@…" → "Ana Lopez": a first name to start with, changed in Settings. */
const nameFrom = (email) =>
  email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 40) || 'Someone';

export class Accounts extends DurableObject {
  constructor(state, env) {
    super(state, env);
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, id TEXT UNIQUE, name TEXT, color TEXT, pic BLOB, pic_type TEXT, pic_v INTEGER, created INTEGER);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT, created INTEGER, seen INTEGER);
      CREATE TABLE IF NOT EXISTS rooms (room TEXT, email TEXT, role TEXT, name TEXT, owner TEXT, link TEXT, PRIMARY KEY (room, email));`);
    // Whether anyone with the link may open the room: added after the table was.
    if (!this.sql.exec('PRAGMA table_info(rooms)').toArray().some((c) => c.name === 'open')) this.sql.exec('ALTER TABLE rooms ADD COLUMN open INTEGER DEFAULT 0');
  }

  row(email) {
    return this.sql.exec('SELECT email, id, name, color, pic_v FROM users WHERE email = ?', email).toArray()[0] || null;
  }

  /** What others may see of a person, and what they see of themselves. */
  profile(email) {
    const u = this.row(email);
    return u ? { id: u.id, email: u.email, name: u.name, color: u.color, pic: u.pic_v ? `/a/${u.id}?v=${u.pic_v}` : null } : null;
  }

  /** After Cloudflare Access vouched for `email`: the account, made on first sign-in, and a new session. */
  async signIn(email) {
    if (!this.row(email)) {
      const color = COLORS[[...email].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
      this.sql.exec('INSERT INTO users (email, id, name, color, created) VALUES (?, ?, ?, ?, ?)', email, random(12).toLowerCase(), nameFrom(email), color, Date.now());
    }
    const token = random(40);
    this.sql.exec('INSERT INTO sessions (hash, email, created, seen) VALUES (?, ?, ?, ?)', await hashOf(token), email, Date.now(), Date.now());
    return { token, user: this.profile(email) };
  }

  /** Who a session token belongs to, or null. */
  async session(token) {
    const h = await hashOf(token);
    const s = this.sql.exec('SELECT email, seen FROM sessions WHERE hash = ?', h).toArray()[0];
    if (!s) return null;
    if (Date.now() - s.seen > IDLE) {
      this.sql.exec('DELETE FROM sessions WHERE hash = ?', h);
      return null;
    }
    if (Date.now() - s.seen > DAY) this.sql.exec('UPDATE sessions SET seen = ? WHERE hash = ?', Date.now(), h);
    return this.profile(s.email);
  }

  async signOut(token) {
    this.sql.exec('DELETE FROM sessions WHERE hash = ?', await hashOf(token));
    return { ok: true };
  }

  update(email, { name, color } = {}) {
    if (typeof name === 'string' && clean(name)) this.sql.exec('UPDATE users SET name = ? WHERE email = ?', clean(name), email);
    if (COLORS.includes(color)) this.sql.exec('UPDATE users SET color = ? WHERE email = ?', color, email);
    // The projects this person owns show the new name too.
    this.sql.exec('UPDATE rooms SET owner = ? WHERE room IN (SELECT room FROM rooms WHERE email = ? AND role = ?)', this.row(email).name, email, 'owner');
    return this.profile(email);
  }

  setPicture(email, bytes, type) {
    if (bytes === null) this.sql.exec('UPDATE users SET pic = NULL, pic_type = NULL, pic_v = NULL WHERE email = ?', email);
    else this.sql.exec('UPDATE users SET pic = ?, pic_type = ?, pic_v = ? WHERE email = ?', bytes, type, Date.now() % 1e9, email);
    return this.profile(email);
  }

  picture(id) {
    const r = this.sql.exec('SELECT pic, pic_type FROM users WHERE id = ? AND pic IS NOT NULL', id).toArray()[0];
    return r ? { bytes: r.pic, type: r.pic_type } : null;
  }

  /** The projects someone owns or was invited to, by name, with how many others may open each. */
  rooms(email) {
    return this.sql
      .exec("SELECT r.room, r.role, r.name, r.owner, r.link, r.open, (SELECT COUNT(*) FROM rooms m WHERE m.room = r.room AND m.role != 'owner') AS people FROM rooms r WHERE r.email = ? ORDER BY r.name COLLATE NOCASE", email)
      .toArray()
      .map((r) => ({ ...r, open: !!r.open }));
  }

  /** A room says who may open it: `rows` of {email, role, link}, with its name and owner. */
  index(room, { name, owner, rows, open = false }) {
    this.sql.exec('DELETE FROM rooms WHERE room = ?', room);
    for (const r of rows) this.sql.exec('INSERT OR REPLACE INTO rooms (room, email, role, name, owner, link, open) VALUES (?, ?, ?, ?, ?, ?, ?)', room, r.email, r.role, clean(name, 80), clean(owner), r.link, open ? 1 : 0);
    return { ok: true };
  }

  /** Names for emails, for the people a room lists: only of those who signed in here. */
  names(emails) {
    const out = {};
    for (const e of emails.slice(0, 200)) {
      const p = this.profile(e);
      if (p) out[e] = { name: p.name, color: p.color, pic: p.pic };
    }
    return out;
  }
}
