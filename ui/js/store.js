import { canEdit } from './cloud.js';
/** One shared state object and a few events. No framework: modules read `S` and listen. */

export const S = {
  project: null,
  pages: [],
  comments: [],
  sources: {},
  chrome: true,
  page: null, // slug of the page on screen
  tool: 'select', // select | frame | comment | note | hand
  sel: [], // selected item ids
  comment: null, // selected comment id
  element: null, // the picked element: {item, i, anchor, rect, styles, node}; with several, the last one picked
  elements: [], // every picked element, all in one screen; S.element is one of them
  holding: false, // a drag in the design panel (a gradient stop) is under way: the panel waits to redraw
  editing: null, // id of the screen whose text is being retyped
  interact: null, // id of the frame the pointer goes into
  panel: 'comments', // comments | inspect
  filter: 'open', // comment list filter
  review: null, // {queue: [ids], i} while reviewing
  working: [], // ids of the screens an agent is editing now
  components: [], // the kit: {name, file, about, link, uses, screens}
  side: 'design', // the left panel's tab: design | components | tokens
  theme: null, // the token scope shown on the screens, such as a dark theme
};

const subs = new Map();

export function on(events, fn) {
  for (const e of events.split(' ')) {
    if (!subs.has(e)) subs.set(e, new Set());
    subs.get(e).add(fn);
  }
}

let pagesRef = null;
const itemIndex = new Map();
let commentsRef = null;
const commentsIndex = new Map();

function ensureItems() {
  if (pagesRef === S.pages) return;
  pagesRef = S.pages;
  itemIndex.clear();
  for (const p of S.pages) for (const it of p.items) itemIndex.set(it.id, it);
}

function ensureComments() {
  if (commentsRef === S.comments) return;
  commentsRef = S.comments;
  commentsIndex.clear();
  for (const c of S.comments) {
    let list = commentsIndex.get(c.item);
    if (!list) commentsIndex.set(c.item, (list = []));
    list.push(c);
  }
}

export function emit(event, data) {
  if (event === 'state') {
    pagesRef = null;
    commentsRef = null;
  }
  for (const fn of subs.get(event) || []) fn(data);
}

export const page = () => S.pages.find((p) => p.slug === S.page) || null;
export const items = () => page()?.items || [];
export const allItems = () => S.pages.flatMap((p) => p.items);
export const item = (id) => {
  if (!id) return null;
  ensureItems();
  return itemIndex.get(id) || null;
};
export const isFrame = (it) => it.kind === 'html' || it.kind === 'jsx' || it.kind === 'live';
/** A page of the running app: it has screens, and every one is a live screen. */
export const isLivePage = (p) => {
  const frames = p.items.filter(isFrame);
  return frames.length > 0 && frames.every((i) => i.kind === 'live');
};
/** In a list of live pages, the ", live" a page's name may end with says nothing new. */
export const shortTitle = (p, live = isLivePage(p)) => (live ? p.title.replace(/[,\s–-]+live$/i, '') || p.title : p.title);
export const commentsOf = (id) => {
  ensureComments();
  return commentsIndex.get(id) || [];
};
export const comment = (id) => S.comments.find((c) => c.id === id) || null;

export const counts = (list = S.comments) => {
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
export const isLocked = (it) => !!it && (!!it.locked || !!S.pages.find((p) => p.slug === it.page)?.locked);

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

export function setPanel(panel) {
  S.panel = panel;
  document.getElementById('app').classList.remove('no-right');
  emit('panel');
}

/** How an anchor reads in one line. */
export function describe(a) {
  if (!a || !a.tag) return '';
  const text = a.text ? ` “${a.text.length > 36 ? a.text.slice(0, 36) + '…' : a.text}”` : '';
  return `${a.component ? a.component.split(' < ')[0] : a.tag}${text}`;
}
