import { attempt, h, menu, mount } from './dom.js';
import { icon } from './icons.js';
import { shortTitle } from './store.js';

/**
 * The tab row across the top of the canvas and of Your designs, as Paper has
 * it: Your designs first, then the pages you have open, from any project. The
 * row belongs to this machine (the server keeps it in ~/.taste/tabs.json), so
 * every canvas shows the same tabs. A tab of another project loads that
 * project's canvas in this window; in the Mac app the app finds or starts it.
 */

/** tabs: [{ repo, page, project, title, icon, live }]; active: the tab last on screen. */
export const T = { tabs: [], active: null, leaving: false };
export const same = (a, b) => !!a && !!b && a.repo === b.repo && a.page === b.page;

const native = () => document.documentElement.classList.contains('native') && !!window.webkit?.messageHandlers?.taste;
const post = (msg) => window.webkit.messageHandlers.taste.postMessage(msg);

async function call(method, path, body) {
  const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${method} ${path} failed`);
  return data;
}

// here: the tab on screen, or null on Your designs. show: shows a tab without loading a page, when it can.
// pages: this canvas's project and its pages, for the + menu.
let hooks = { el: null, here: () => null, show: () => false, pages: () => null };

export async function loadTabs() {
  const r = await call('GET', '/api/home/tabs').catch(() => null);
  if (r) Object.assign(T, { tabs: r.tabs.filter((t) => !t.missing), active: r.active });
}

export const saveTabs = () => call('PUT', '/api/home/tabs', { tabs: T.tabs.map(({ repo, page }) => ({ repo, page })), active: T.active && { repo: T.active.repo, page: T.active.page } }).catch(() => {});

/** Your designs: the app shows them in this window; a browser goes to the dashboard this server also serves. */
export function goHome() {
  if (native()) post('home');
  else location.assign('/home');
}

/** Shows a tab: here when this canvas has the page, or else that project's canvas. A tab with no page opens the project where it was. */
export async function goTo(tab) {
  if (tab.page && hooks.show(tab)) return;
  if (tab.page) T.active = { repo: tab.repo, page: tab.page };
  T.leaving = true;
  await saveTabs();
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

/** Closes a tab. Closing the one on screen shows its neighbour, or Your designs after the last. */
export async function closeTab(tab = hooks.here()) {
  const i = T.tabs.findIndex((t) => same(t, tab));
  if (i < 0) return;
  T.tabs.splice(i, 1);
  if (!same(tab, hooks.here())) return saveTabs(), renderTabs();
  const next = T.tabs[Math.min(i, T.tabs.length - 1)];
  if (next) return goTo(next);
  T.active = null;
  T.leaving = true;
  await saveTabs();
  goHome();
}

export function stepTab(by) {
  const n = T.tabs.length;
  if (!n) return;
  const i = T.tabs.findIndex((t) => same(t, hooks.here()));
  if (i < 0) return goTo(T.tabs[by > 0 ? 0 : n - 1]);
  if (n > 1) goTo(T.tabs[(i + by + n) % n]);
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
    { class: on ? 'is-active' : '', role: 'presentation' },
    h(
      'button.tab-main',
      { role: 'tab', 'aria-selected': String(on), title: `${t.project}: ${t.title}`, onclick: () => goTo(t), onauxclick: (e) => e.button === 1 && closeTab(t) },
      h('span.tab-glyph', {}, icon(t.icon || (t.live ? 'live' : 'page'), 13)),
      multi ? h('span.tab-project', {}, t.project) : null,
      h('span.tab-name', {}, name),
      hooks.busy?.(t) ? h('span.is-busy', { title: 'An agent is working here' }) : null,
    ),
    h('button.tab-close', { title: native() ? 'Close tab  ⌘W' : 'Close tab', 'aria-label': `Close ${name}`, onclick: () => closeTab(t) }, icon('close', 12)),
  );
}

export function renderTabs() {
  const el = hooks.el;
  if (!el) return;
  const here = hooks.here();
  const multi = new Set(T.tabs.map((t) => t.repo)).size > 1;
  mount(
    el,
    h('button.tab-home', { class: here ? '' : 'is-active', 'aria-current': here ? null : 'page', title: native() ? 'Your designs  ⇧⌘H' : 'Your designs', 'aria-label': 'Your designs', onclick: () => here && goHome() }, icon('home', 14)),
    h('div.tab-list', { role: 'tablist', 'aria-label': 'Open pages' }, T.tabs.map((t) => tab(t, here, multi))),
    h('button.tab-add', { title: 'Open a page', 'aria-label': 'Open a page', 'aria-haspopup': 'menu', onclick: more }, icon('plus', 14)),
  );
  el.querySelector('.tab.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function initTabBar(el, given) {
  hooks = { ...hooks, ...given, el };
  // The Mac app moves its window by the tab row, as by a title bar.
  el.addEventListener('mousedown', (e) => {
    if (native() && e.button === 0 && !e.target.closest('button')) post(e.detail === 2 ? 'zoom' : 'drag');
  });
  // The app's ⌘W closes the tab on screen; on Your designs there is none, and the window closes.
  window.tasteTabs = { close: () => !!hooks.here() && (closeTab(), true) };
  // Back to a page the browser kept: another canvas may have changed the row since.
  addEventListener('pageshow', (e) => e.persisted && ((T.leaving = false), loadTabs().then(renderTabs)));
}
