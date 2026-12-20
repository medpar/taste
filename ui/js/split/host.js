import { h } from '../dom.js';
import { closeTab, goHome, goTo, initTabBar, loadTabs, placeTab, renderTabs, saveTabs, stepTab } from '../tabbar.js';
import { MAX_PANES, T, leave, ref, same, splitOf, tabOf, tidy } from './model.js';
import { MIN, resizer } from './resize.js';

/**
 * The split view: the tab row, and the tabs of one split side by side, each
 * pane that project's own canvas in a frame (`pane.js`). The pane last
 * clicked is the one the row, ⌘W and ⌃Tab act on. Frames are never moved in
 * the page, which would reload them: their order is CSS `order`.
 */

const box = document.getElementById('panes');
/** [{ tab: { repo, page }, el, frame, wait, state }] in no particular order. */
let panes = [];
let focused = null;
const urls = new Map();

/** A project's canvas: the one running, or one started for it. */
function urlOf(repo) {
  if (!urls.has(repo)) {
    const asked = fetch('/api/home/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo }) })
      .then((r) => r.json().then((d) => (r.ok ? d.url : Promise.reject(new Error(d.error || 'The canvas did not open.')))));
    urls.set(repo, asked);
    asked.catch(() => urls.delete(repo));
  }
  return urls.get(repo);
}

const label = (tab) => {
  const t = tabOf(tab) || tab;
  return t.project ? `${t.project}: ${t.title}` : t.page;
};

function create(tab) {
  const p = { tab: ref(tab), state: null };
  p.frame = h('iframe', { name: 'taste-pane', title: label(tab), allow: 'clipboard-read; clipboard-write' });
  p.wait = h('p.pane-wait', {}, `Opening ${label(tab)}`);
  p.el = h('section.pane', { 'aria-label': label(tab) }, p.wait, p.frame);
  // A frame loads a blank page before it has an address; the canvas shows once it has loaded.
  p.frame.addEventListener('load', () => p.frame.getAttribute('src') && p.el.classList.add('is-ready'));
  box.append(p.el);
  urlOf(tab.repo)
    .then((base) => (p.frame.src = new URL(`/?page=${encodeURIComponent(tab.page)}&pane=1`, base).href))
    .catch((e) => (p.wait.textContent = `Taste could not open ${label(tab)}. ${e.message}`));
  return p;
}

/** The split on screen: the focused pane's, or any pane's. */
const current = () => splitOf(focused?.tab) || panes.map((p) => splitOf(p.tab)).find(Boolean) || null;

function focus(p, keys = true) {
  if (!p) return;
  const moved = focused !== p;
  focused = p;
  for (const x of panes) x.el.classList.toggle('is-focused', x === p);
  T.active = ref(p.tab);
  if (keys) p.frame.contentWindow?.focus();
  if (moved) saveTabs(), renderTabs();
  document.title = `${label(p.tab)}: Taste`;
}

/** Lays the panes out as the row says; a split that is gone leaves a page on its own. */
function layout() {
  const s = current();
  if (!s) {
    const left = panes.map((p) => tabOf(p.tab)).find(Boolean);
    return left ? goTo(left) : goHome();
  }
  const keep = [];
  s.panes.forEach((tab, i) => {
    const p = panes.find((x) => same(x.tab, tab)) || create(tab);
    p.el.style.order = String(i * 2);
    p.el.style.flexGrow = String(s.sizes[i]);
    p.frame.title = label(tab);
    p.el.setAttribute('aria-label', label(tab));
    keep.push(p);
  });
  for (const p of panes) if (!keep.includes(p)) p.el.remove();
  panes = keep;
  box.querySelectorAll('.pane-divider').forEach((d) => d.remove());
  const els = () => current().panes.map((t) => panes.find((p) => same(p.tab, t)).el);
  for (let i = 0; i < panes.length - 1; i++) box.append(resizer(i, { split: current, els, saved: saveTabs }));
  focus(keep.includes(focused) ? focused : panes.find((p) => same(p.tab, T.active)) || panes[0], false);
  saveTabs();
  renderTabs();
  return true;
}

/** A pane says which page it shows: it may have gone to another page of its project. */
function heard(p, m) {
  p.state = m;
  const before = JSON.stringify([T.tabs, T.splits, T.active]);
  const was = p.tab;
  const now = ref(m.tab);
  if (!same(was, now)) {
    if (!tabOf(now)) T.tabs.splice(T.tabs.indexOf(tabOf(was)) + 1, 0, m.tab);
    // A page another pane shows: the two trade pages. A page of another split leaves it.
    const other = panes.find((x) => x !== p && same(x.tab, now));
    if (!other && splitOf(now)) leave(now);
    const s = splitOf(was);
    if (s) s.panes = s.panes.map((x) => (same(x, was) ? now : other && same(x, now) ? ref(was) : x));
    if (other) {
      other.tab = ref(was);
      urlOf(was.repo).then((base) => other.frame.contentWindow?.postMessage({ taste: 'host', type: 'show', page: was.page }, new URL(base).origin));
    }
    p.tab = now;
  }
  // The project's tabs follow its pages: new titles, and no tab for a page that went away.
  const pages = new Map(m.pages.map((x) => [x.page, x]));
  T.tabs = T.tabs.filter((t) => t.repo !== now.repo || pages.has(t.page)).map((t) => (t.repo === now.repo ? pages.get(t.page) : t));
  tidy();
  if (p === focused) T.active = now;
  // Most reports change nothing but what agents work on.
  if (JSON.stringify([T.tabs, T.splits, T.active]) === before) return renderTabs();
  layout();
}

addEventListener('message', (e) => {
  const p = panes.find((x) => x.frame.contentWindow === e.source);
  const m = e.data;
  if (!p || m?.taste !== 'pane') return;
  if (m.type === 'focus') focus(p, false);
  else if (m.type === 'state') heard(p, m);
  else if (m.type === 'goTo') goTo(tabOf(m.tab) || m.tab);
  else if (m.type === 'close') closeTab(tabOf(m.tab) || tabOf(p.tab));
  else if (m.type === 'step') stepTab(m.by);
  else if (m.type === 'home') goHome();
});

// The row's own keys, while the focus is on the row rather than in a pane.
addEventListener('keydown', (e) => {
  if (e.ctrlKey && !e.metaKey && e.key === 'Tab') e.preventDefault(), stepTab(e.shiftKey ? -1 : 1);
});

/** Whether one more pane fits: four at most, none narrower than MIN. */
const room = () => {
  const s = current();
  return !s || (s.panes.length < MAX_PANES && box.clientWidth / (s.panes.length + 1) >= MIN);
};

/** Dropping a tab on a pane: its outer quarters put it beside, its middle in its place. */
function zones(tab) {
  const s = current();
  if (!s) return [];
  const full = !room() && !s.panes.some((p) => same(p, tab));
  return panes.flatMap((p) => {
    if (same(p.tab, tab)) return [];
    const r = p.el.getBoundingClientRect();
    const q = r.width / 4;
    const whole = { left: r.left, top: r.top, width: r.width, height: r.height };
    const half = { top: r.top, width: r.width / 2, height: r.height };
    const out = [{ hit: full ? whole : { ...whole, left: r.left + q, width: r.width - 2 * q }, rect: whole, label: 'Open here', run: () => placeTab(tab, p.tab, 'replace') }];
    if (!full) {
      out.push({ hit: { ...whole, width: q }, rect: { ...half, left: r.left }, label: 'Open on the left', run: () => placeTab(tab, p.tab, 'before') });
      out.push({ hit: { ...whole, left: r.right - q, width: q }, rect: { ...half, left: r.left + r.width / 2 }, label: 'Open on the right', run: () => placeTab(tab, p.tab, 'after') });
    }
    return out;
  });
}

initTabBar(document.getElementById('tabs'), {
  here: () => (focused ? tabOf(focused.tab) || focused.tab : null),
  // A pane counts while its split lasts: once it is gone, its page opens on its own.
  shown: (tab) => !!splitOf(tab) && panes.some((p) => same(p.tab, tab)),
  show: (tab) => {
    const p = splitOf(tab) && panes.find((x) => same(x.tab, tab));
    return !!p && (focus(p), true);
  },
  changed: layout,
  room,
  target: () => {
    const s = current();
    return s && s.panes.at(-1);
  },
  busy: (t) => panes.some((p) => p.state && p.tab.repo === t.repo && p.state.working.some((id) => id.startsWith(t.page + '/'))),
  pages: () => {
    const st = focused?.state;
    return st && { repo: st.tab.repo, name: st.tab.project, pages: st.pages.map((x) => ({ slug: x.page, title: x.title, icon: x.icon, live: x.live })) };
  },
  zones,
});

// The split of the tab last on screen; the first pane made finds it for the layout.
loadTabs().then(() => {
  const s = splitOf(T.active) || T.splits[0];
  if (!s) return T.active ? goTo(T.active) : goHome();
  if (!splitOf(T.active)) T.active = ref(s.panes[0]);
  focused = create(T.active);
  panes = [focused];
  layout();
  focused.frame.contentWindow?.focus();
});
