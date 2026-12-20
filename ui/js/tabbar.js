import { attempt, h, menu, mount, toast } from './dom.js';
import { icon } from './icons.js';
import { shortTitle } from './store.js';
import { T, join, leave, move, ref, same, splitOf, tidy } from './split/model.js';
import { PANE, toHost } from './split/pane.js';
import { justDragged, startDrag } from './split/drag.js';

/**
 * The tab row across the top of the canvas and of Your designs, as Paper has
 * it: Your designs first, then the pages you have open, from any project. The
 * row belongs to this machine (the server keeps it in ~/.taste/tabs.json), so
 * every canvas shows the same tabs. A tab of another project loads that
 * project's canvas in this window; in the Mac app the app finds or starts it.
 * Tabs in a split show side by side on /split (`split/host.js`), each pane a
 * canvas in a frame; a canvas in a pane hands what its row would do to the host.
 */

export { T, same };

const native = () => document.documentElement.classList.contains('native') && !!window.webkit?.messageHandlers?.taste;
const post = (msg) => window.webkit.messageHandlers.taste.postMessage(msg);

async function call(method, path, body) {
  const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${method} ${path} failed`);
  return data;
}

// here: the tab on screen, or null on Your designs. show: shows a tab without loading a page, when it can.
// pages: this canvas's project and its pages, for the + menu. On /split: shown, whether a tab is in a pane;
// changed, which lays the panes out again after the row changed; target, the pane a new one goes beside;
// room, whether one more pane fits.
// zones: where a dragged tab may land outside the row.
let hooks = { el: null, here: () => null, show: () => false, pages: () => null, zones: () => [] };
const shown = (tab) => (hooks.shown ? hooks.shown(tab) : same(tab, hooks.here()));

export async function loadTabs() {
  const r = await call('GET', '/api/home/tabs').catch(() => null);
  if (r) Object.assign(T, { tabs: r.tabs.filter((t) => !t.missing), active: r.active, splits: r.splits || [] });
  tidy();
}

export function saveTabs() {
  tidy();
  return call('PUT', '/api/home/tabs', { tabs: T.tabs.map(ref), active: ref(T.active), splits: T.splits }).catch(() => {});
}

/** Your designs: the app shows them in this window; a browser goes to the dashboard this server also serves. */
export function goHome() {
  if (PANE) return toHost('home');
  if (native()) post('home');
  else location.assign('/home');
}

/** Shows a tab: here when this canvas has the page, its split when it has one, or else that project's canvas. A tab with no page opens the project where it was. */
export async function goTo(tab) {
  if (PANE) return toHost('goTo', { tab: ref(tab) });
  const split = tab.page && splitOf(tab);
  if (tab.page && (!split || hooks.shown?.(tab)) && hooks.show(tab)) return;
  if (tab.page) T.active = ref(tab);
  T.leaving = true;
  await saveTabs();
  // Every Taste server serves the split view, so it opens where this page is.
  if (split) return location.assign('/split');
  // The app may not open it (a folder without a taste folder, say): then this page carries on.
  if (native()) return post({ type: 'open', repo: tab.repo, page: tab.page || '' }), setTimeout(() => (T.leaving = false), 4000);
  const r = await attempt(() => call('POST', '/api/home/open', { repo: tab.repo }));
  if (r?.url) location.assign(new URL(tab.page ? `/?page=${encodeURIComponent(tab.page)}` : '/', r.url).href);
  else T.leaving = false;
}

/** Opens a project from Your designs: on its tab, when it has one. */
export function openProject(repo) {
  const mine = T.tabs.filter((t) => t.repo === repo);
  return goTo(mine.find((t) => same(t, T.active)) || mine.at(-1) || { repo, page: null });
}

/** A page that has no tab yet gets one beside the tab on screen. */
function openNew(tab) {
  if (!T.tabs.some((t) => same(t, tab))) {
    const at = T.tabs.findIndex((t) => same(t, hooks.here() || T.active));
    T.tabs.splice(at < 0 ? T.tabs.length : at + 1, 0, tab);
  }
  return goTo(tab);
}

// The tabs closed in this window, latest last, for Reopen closed tab.
const closed = [];
const forget = (tabs) => closed.push(...tabs.map((t) => ({ ...t })));

/** Closes a tab. Closing the one on screen shows its neighbour, or Your designs after the last. */
export async function closeTab(tab = hooks.here()) {
  if (PANE) return toHost('close', { tab: ref(tab) });
  const i = T.tabs.findIndex((t) => same(t, tab));
  if (i < 0) return;
  const was = shown(tab);
  forget([T.tabs[i]]);
  T.tabs.splice(i, 1);
  tidy();
  if (!was) return saveTabs(), renderTabs();
  if (hooks.changed?.()) return;
  const next = T.tabs[Math.min(i, T.tabs.length - 1)];
  if (next) return goTo(next);
  T.active = null;
  T.leaving = true;
  await saveTabs();
  goHome();
}

/** Closes every tab `drop` picks. When the one on screen goes, `keep` (a tab that stays) is shown, else the last. */
async function closeMany(drop, keep) {
  const gone = T.tabs.filter(drop);
  if (!gone.length) return;
  const was = gone.some(shown);
  forget(gone);
  T.tabs = T.tabs.filter((t) => !gone.includes(t));
  tidy();
  if (!was) return saveTabs(), renderTabs();
  if (hooks.changed?.()) return;
  const next = (keep && T.tabs.find((t) => same(t, keep))) || T.tabs.at(-1);
  if (next) return goTo(next);
  T.active = null;
  T.leaving = true;
  await saveTabs();
  goHome();
}

/** Brings back the tab closed last, beside the one on screen. */
function reopen() {
  const tab = closed.pop();
  if (!tab) return;
  if (T.tabs.some((t) => same(t, tab))) return reopen();
  openNew(tab);
}

export function stepTab(by) {
  if (PANE) return toHost('step', { by });
  const n = T.tabs.length;
  if (!n) return;
  const i = T.tabs.findIndex((t) => same(t, hooks.here()));
  if (i < 0) return goTo(T.tabs[by > 0 ? 0 : n - 1]);
  if (n > 1) goTo(T.tabs[(i + by + n) % n]);
}

/** After the splits changed: the split view lays its panes out again; a canvas whose page joined a split opens it. */
function changed() {
  if (hooks.changed?.()) return;
  const here = hooks.here();
  if (here && splitOf(here)) return goTo(here);
  saveTabs();
  renderTabs();
}

/** Shows `tab` beside `target`, a tab on screen: 'before' or 'after' it, or in its place ('replace'). */
export function placeTab(tab, target, side) {
  if (!join(tab, target, side)) return toast('A split shows four pages at most.');
  changed();
}

/** Opens a tab to the side of what is on screen. */
const toSide = (tab) => placeTab(tab, hooks.target?.() || hooks.here(), 'after');

function tabMenu(e, t) {
  e.preventDefault();
  const here = hooks.here();
  const split = splitOf(t);
  const i = T.tabs.indexOf(t);
  menu({ x: e.clientX, y: e.clientY + 4 }, [
    here && !shown(t) ? { label: 'Open to the side', disabled: hooks.room?.() === false, run: () => toSide(t) } : null,
    split ? { label: 'Remove from split view', run: () => (leave(t), changed()) } : null,
    '-',
    { label: 'Close tab', kbd: native() && same(t, here) ? '⌘W' : '', run: () => closeTab(t) },
    { label: 'Close other tabs', disabled: T.tabs.length < 2, run: () => closeMany((x) => x !== t, t) },
    { label: 'Close tabs to the right', disabled: i >= T.tabs.length - 1, run: () => closeMany((x) => T.tabs.indexOf(x) > i, t) },
    { label: 'Close all tabs', run: () => closeMany(() => true) },
    closed.length ? '-' : null,
    closed.length ? { label: 'Reopen closed tab', run: reopen } : null,
  ]);
}

const none = { label: 'Every page has a tab', disabled: true, run() {} };

/** A project's pages that have no tab: designs, then the running app. */
function pageItems(repo, project, pages) {
  const open = new Set(T.tabs.filter((t) => t.repo === repo).map((t) => t.page));
  const rest = pages.filter((p) => !open.has(p.slug));
  const item = (p) => ({ label: p.title, run: () => openNew({ repo, page: p.slug, project, title: p.title, icon: p.icon, live: p.live }) });
  const designs = rest.filter((p) => !p.live).map(item);
  const live = rest.filter((p) => p.live).map(item);
  return [...designs, designs.length && live.length ? '-' : null, ...live].filter(Boolean);
}

async function projectMenu(anchor, d) {
  const r = await attempt(() => call('GET', `/api/home/pages?repo=${encodeURIComponent(d.repo)}`));
  if (!r) return;
  const items = pageItems(r.repo, r.name, r.pages);
  menu(anchor, [{ label: r.name, disabled: true, run() {} }, '-', ...(items.length ? items : [none])]);
}

/** +: this project's pages without a tab, then your other projects, each with its pages. */
async function more(e) {
  const anchor = e.currentTarget;
  const mine = hooks.pages();
  const r = await call('GET', '/api/home').catch(() => ({ designs: [] }));
  const others = r.designs.filter((d) => !d.archived && !d.missing && !d.error && d.repo !== mine?.repo);
  const items = [
    ...(mine ? pageItems(mine.repo, mine.name, mine.pages) : []),
    mine && others.length ? '-' : null,
    ...others.map((d) => ({ label: d.name, kbd: '›', run: () => projectMenu(anchor, d) })),
  ].filter(Boolean);
  menu(anchor, items.length ? items : [none]);
}

function tab(t, here, multi) {
  const on = same(t, here);
  const name = shortTitle(t, t.live);
  return h(
    'div.tab',
    { class: on ? 'is-active' : '', role: 'presentation', oncontextmenu: (e) => tabMenu(e, t) },
    h(
      'button.tab-main',
      {
        role: 'tab',
        'aria-selected': String(on),
        title: `${t.project}: ${t.title}`,
        onclick: () => !justDragged() && goTo(t),
        onauxclick: (e) => e.button === 1 && closeTab(t),
        onpointerdown: (e) => startDrag(e, t, { list: hooks.el.querySelector('.tab-list'), drop: (at) => (move(t, at), changed()), zones: () => hooks.zones(t) }),
      },
      h('span.tab-glyph', {}, icon(t.icon || (t.live ? 'live' : 'page'), 13)),
      multi ? h('span.tab-project', {}, t.project) : null,
      h('span.tab-name', {}, name),
      hooks.busy?.(t) ? h('span.is-busy', { title: 'An agent is working here' }) : null,
    ),
    h('button.tab-close', { title: native() ? 'Close tab  ⌘W' : 'Close tab', 'aria-label': `Close ${name}`, onclick: () => closeTab(t) }, icon('close', 12)),
  );
}

/** The row: single tabs, and each split's tabs held together, joined to the page when on screen. */
function units(here, multi) {
  const out = [];
  for (const t of T.tabs) {
    const s = splitOf(t);
    const last = out.at(-1);
    if (s && last?.split === s) last.el.append(tab(t, here, multi));
    else if (s) out.push({ split: s, el: h('div.tab-group', { role: 'presentation', class: s.panes.some(shown) ? 'is-active' : '' }, tab(t, here, multi)) });
    else out.push({ el: tab(t, here, multi) });
  }
  return out.map((u) => u.el);
}

export function renderTabs() {
  const el = hooks.el;
  if (!el) return;
  const here = hooks.here();
  const multi = new Set(T.tabs.map((t) => t.repo)).size > 1;
  mount(
    el,
    h('button.tab-home', { class: here ? '' : 'is-active', 'aria-current': here ? null : 'page', title: native() ? 'Your designs  ⇧⌘H' : 'Your designs', 'aria-label': 'Your designs', onclick: () => here && goHome() }, icon('home', 14)),
    h('div.tab-list', { role: 'tablist', 'aria-label': 'Open pages' }, units(here, multi)),
    h('button.tab-add', { title: 'Open a page', 'aria-label': 'Open a page', 'aria-haspopup': 'menu', onclick: more }, icon('plus', 14)),
  );
  el.querySelector('.tab.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function initTabBar(el, given) {
  hooks = { ...hooks, ...given, el };
  hooks.zones ||= () => [];
  // The Mac app moves its window by the tab row, as by a title bar.
  el.addEventListener('mousedown', (e) => {
    if (native() && e.button === 0 && !e.target.closest('button')) post(e.detail === 2 ? 'zoom' : 'drag');
  });
  // The app's ⌘W closes the tab on screen; on Your designs there is none, and the window closes.
  window.tasteTabs = { close: () => !!hooks.here() && (closeTab(), true) };
  // Back to a page the browser kept: another canvas may have changed the row since.
  addEventListener('pageshow', (e) => e.persisted && ((T.leaving = false), loadTabs().then(renderTabs)));
}
