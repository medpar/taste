/**
 * Who is using this canvas. On the owner's computer CLOUD is null. A shared
 * copy, opened from a link, is Taste's own canvas served by the relay with a
 * `taste-cloud` tag that says what the link may do: `{role, project, owner, link}`.
 */

const tag = document.querySelector('meta[name="taste-cloud"]');
export const CLOUD = tag ? JSON.parse(tag.content) : null;

/** False on a comment link: the design is there to look at and talk about. */
export const canEdit = () => !CLOUD || CLOUD.role !== 'comment';

export const COLORS = ['#e5484d', '#f76b15', '#ffb224', '#30a46c', '#12a594', '#0090ff', '#6e56cf', '#d6409f'];

const KEY = 'taste.me';

let cachedMe = null;

/** Your name and colour, as the other people in a shared project see them. */
export function me() {
  if (cachedMe) return cachedMe;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY));
  } catch {}
  const out = { name: saved?.name || '', color: COLORS.includes(saved?.color) ? saved.color : COLORS[5], pic: typeof saved?.pic === 'string' ? saved.pic : null };
  // Signed in on the relay, a shared copy is that account: the relay says so too.
  cachedMe = CLOUD?.user ? { ...out, name: CLOUD.user.name, color: CLOUD.user.color, pic: CLOUD.user.pic } : out;
  return cachedMe;
}

export function setMe(patch) {
  const next = { ...me(), ...patch };
  cachedMe = CLOUD?.user ? { ...next, name: CLOUD.user.name, color: CLOUD.user.color, pic: CLOUD.user.pic } : next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  return cachedMe;
}

/** A picture's address: relay paths stay as they are in a shared copy, and get the relay's origin on the owner's computer. */
export const picUrl = (pic, relay = '') => (!pic ? null : /^https?:/.test(pic) ? pic : CLOUD ? pic : relay + pic);

export const initials = (name) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0].toUpperCase())
    .join('') || '?';

if (CLOUD) document.documentElement.classList.add('cloud', `cloud-${CLOUD.role}`);
