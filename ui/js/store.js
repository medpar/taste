import { canEdit } from './cloud.js';
/** One shared state object and a few events. No framework: modules read `S` and listen. */

export const S = {
  project: null,
  pages: [],
  comments: [],
  sources: {},
  chrome: true,
  live: null, // the live screens: {syncing, checkedAt, signingIn} (panels/live.js)
  page: null, // slug of the page on screen
  tool: 'select', // select | frame | comment | note | hand
  sel: [], // selected item ids
  walking: false, // the arrows go through the left panel: a screen passed over keeps its layers folded (panels/side-keys.js)
  comment: null, // selected comment id
  element: null, // the picked element: {item, i, anchor, rect, styles, node}; with several, the last one picked
  elements: [], // every picked element, all in one screen; S.element is one of them
  holding: false, // a drag in the design panel (a gradient stop) is under way: the panel waits to redraw
  editing: null, // id of the screen whose text is being retyped
  interact: null, // id of the frame the pointer goes into
  panel: 'comments', // comments | tasks | inspect
  filter: 'open', // comment list filter
  review: null, // {queue: [ids], i} while reviewing
  tasks: [], // work handed to an agent from here, oldest first (agent/tasks.js)
  agents: [], // the agents this computer can run: {id, name, models}
  agent: null, // who listens and works from outside the canvas: {listening, pending, taken, sessions} (core/sessions.js)
  working: [], // ids of the screens an agent is editing now
  components: [], // the kit: {name, file, about, link, uses, screens}
  side: 'design', // the left panel's tab: design | components | tokens
  theme: null, // the token scope shown on the screens, such as a dark theme
};

const subs = new Map();

export function on(events, fn) {
  const list = events.split(' ');
  for (const e of list) {
    if (!subs.has(e)) subs.set(e, new Set());
    subs.get(e).add(fn);
  }
  return () => {
    for (const e of list) subs.get(e)?.delete(fn);
  };
}

let pagesRef = null;
const pageIndex = new Map();
const itemIndex = new Map();
let allItemsCache = [];

let commentsRef = null;
const commentsIndex = new Map();
const commentById = new Map();
const openByItem = new Map();
const openByPage = new Map();
let defaultCounts = { open: 0, addressed: 0, closed: 0 };

function ensureItems() {
  if (pagesRef === S.pages) return;
  pagesRef = S.pages;
  pageIndex.clear();
  itemIndex.clear();
  const flat = [];
  for (const p of S.pages) {
    pageIndex.set(p.slug, p);
    for (const it of p.items) {
      itemIndex.set(it.id, it);
      flat.push(it);
    }
  }
  allItemsCache = flat;
}

function ensureComments() {
  if (commentsRef === S.comments) return;
  commentsRef = S.comments;
  commentsIndex.clear();
  commentById.clear();
  openByItem.clear();
  openByPage.clear();
  const out = { open: 0, addressed: 0, closed: 0 };
  for (const c of S.comments) {
    commentById.set(c.id, c);
    out[c.status]++;
    let list = commentsIndex.get(c.item);
    if (!list) commentsIndex.set(c.item, (list = []));
    list.push(c);
    if (c.status === 'open' && c.item) {
      openByItem.set(c.item, (openByItem.get(c.item) || 0) + 1);
      const slash = c.item.indexOf('/');
      if (slash > 0) {
        const slug = c.item.slice(0, slash);
        openByPage.set(slug, (openByPage.get(slug) || 0) + 1);
      }
    }
  }
  defaultCounts = out;
}

export function emit(event, data) {
  if (event === 'state') {
    pagesRef = null;
    commentsRef = null;
  }
  for (const fn of subs.get(event) || []) fn(data);
}

export const pageBySlug = (slug) => {
  if (!slug) return null;
  ensureItems();
  return pageIndex.get(slug) || null;
};
export const page = () => pageBySlug(S.page);
export const items = () => page()?.items || [];
export const allItems = () => (ensureItems(), allItemsCache);
export const item = (id) => {
  if (!id) return null;
  ensureItems();
  return itemIndex.get(id) || null;
};
export const isFrame = (it) => it.kind === 'html' || it.kind === 'jsx' || it.kind === 'live';
/** A page of the running app: it has screens, and every one is a live screen. */
export const isLivePage = (p) => {
  let hasFrame = false;
  for (const i of p.items) {
    if (!isFrame(i)) continue;
    hasFrame = true;
    if (i.kind !== 'live') return false;
  }
  return hasFrame;
};
/** In a list of live pages, the ", live" a page's name may end with says nothing new. */
export const shortTitle = (p, live = isLivePage(p)) => (live ? p.title.replace(/[,\s–-]+live$/i, '') || p.title : p.title);
export const commentsOf = (id) => {
  ensureComments();
  return commentsIndex.get(id) || [];
};
export const openCountOf = (id) => (ensureComments(), openByItem.get(id) || 0);
export const openCountInPage = (slug) => (ensureComments(), openByPage.get(slug) || 0);
export const comment = (id) => (id ? (ensureComments(), commentById.get(id) || null) : null);

export const counts = (list = S.comments) => {
  if (list === S.comments) {
    ensureComments();
    return defaultCounts;
  }
  const out = { open: 0, addressed: 0, closed: 0 };
  for (const c of list) out[c.status]++;
  return out;
};

export function setTool(tool) {
  if (S.tool === tool) return;
  // A comment link looks and talks; it does not draw.
  if (!canEdit() && !['select', 'hand', 'comment'].includes(tool)) return;
  S.tool = tool;
  emit('tool');
}

export function select(ids, { comment: c = null, element = null, elements = null } = {}) {
  S.sel = ids;
  S.comment = c;
  S.elements = elements?.length ? elements : element ? [element] : [];
  S.element = element || S.elements[S.elements.length - 1] || null;
  emit('sel');
}

/** Whether an item is locked on the canvas, by itself or by its page. */
export const isLocked = (it) => !!it && (!!it.locked || !!pageBySlug(it.page)?.locked);

export function setPage(slug) {
  if (S.page === slug) return;
  S.page = slug;
  S.sel = [];
  S.element = null;
  S.elements = [];
  S.interact = null;
  try {
    localStorage.setItem(`taste.page.${S.project?.root}`, slug);
  } catch {}
  emit('page');
  emit('sel');
}

/** Switches the right panel's tab and opens the panel if it is collapsed; `reveal: false` leaves a collapsed panel closed. */
export function setPanel(panel, { reveal = true } = {}) {
  const app = document.getElementById('app');
  const closed = app?.classList.contains('no-right');
  if (S.panel === panel && (!closed || !reveal)) return;
  S.panel = panel;
  if (reveal) app?.classList.remove('no-right');
  emit('panel');
}

/** How an anchor reads in one line. */
export function describe(a) {
  if (!a || !a.tag) return '';
  const text = a.text ? ` “${a.text.length > 36 ? a.text.slice(0, 36) + '…' : a.text}”` : '';
  return `${a.component ? a.component.split(' < ')[0] : a.tag}${text}`;
}
