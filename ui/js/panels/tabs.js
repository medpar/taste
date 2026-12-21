import { S, isLivePage, on, setPage } from '../store.js';
import { T, closeTab, goTo, initTabBar, loadTabs, placeTab, renderTabs, same, saveTabs, stepTab } from '../tabbar.js';
import { splitOf } from '../split/model.js';
import { PANE, onHost, toHost } from '../split/pane.js';

/**
 * The canvas's side of the tab row (`../tabbar.js`): opening a page here,
 * from the left panel, a comment or a search, shows it in the tab on screen,
 * as a link does in a browser; ⌘-click, a middle click or Open in new tab
 * give it a tab of its own. Tabs of this project follow renames and leave
 * with deleted pages. In a pane of the split
 * view the host keeps the row: this canvas tells it what it shows.
 */

export { closeTab, stepTab };

let fresh = false; // the next page shown gets a tab of its own

/** Shows a page of this project in a new tab, beside the one on screen. */
export function openInNewTab(slug) {
  fresh = !PANE;
  setPage(slug);
}

const here = () => (S.project && S.page ? { repo: S.project.repo, page: S.page } : null);
const describe = (p) => ({ repo: S.project.repo, page: p.slug, project: S.project.name, title: p.title, icon: p.icon, live: isLivePage(p) });

function settle() {
  if (T.leaving) return;
  const repo = S.project.repo;
  const pages = new Map(S.pages.map((p) => [p.slug, p]));
  const before = JSON.stringify([T.tabs, T.active]);
  T.tabs = T.tabs.filter((t) => t.repo !== repo || pages.has(t.page)).map((t) => (t.repo === repo ? describe(pages.get(t.page)) : t));
  const now = here();
  if (now && !T.tabs.some((t) => same(t, now))) {
    const at = T.tabs.findIndex((t) => same(t, T.active));
    const prev = T.tabs[at];
    // Another page of this project takes the place of the one on screen; a page asked for in a
    // new tab, the first one of a project, or one leaving a split goes beside it.
    if (prev && !fresh && prev.repo === repo && !splitOf(prev)) T.tabs[at] = describe(pages.get(now.page));
    else T.tabs.splice(at < 0 ? T.tabs.length : at + 1, 0, describe(pages.get(now.page)));
  }
  if (now) fresh = false;
  T.active = now;
  // A page in a split shows in its split.
  if (now && splitOf(now)) return goTo(now), false;
  if (JSON.stringify([T.tabs, T.active]) !== before) saveTabs();
  return true;
}

/** Dropping a tab on this canvas: on its left or right half, the two show side by side. */
function zones(tab) {
  const now = here();
  if (!now || same(tab, now)) return [];
  const top = document.getElementById('tabs').getBoundingClientRect().bottom;
  const half = { top, width: innerWidth / 2, height: innerHeight - top };
  return [
    { rect: { ...half, left: 0 }, label: 'Open on the left', run: () => placeTab(tab, now, 'before') },
    { rect: { ...half, left: innerWidth / 2 }, label: 'Open on the right', run: () => placeTab(tab, now, 'after') },
  ];
}

/** In a pane: the host hears which page this is, the project's pages, and what agents work on. */
function initPane() {
  const report = () =>
    S.project &&
    S.page &&
    toHost('state', {
      tab: describe(S.pages.find((p) => p.slug === S.page)),
      pages: S.pages.map(describe),
      working: S.working,
    });
  on('state page working', report);
  onHost((m) => m.type === 'show' && S.pages.some((p) => p.slug === m.page) && setPage(m.page));
}

export function initTabs() {
  if (PANE) return initPane();
  let ready = null;
  initTabBar(document.getElementById('tabs'), {
    here,
    zones,
    busy: (t) => t.repo === S.project?.repo && S.working.some((id) => id.startsWith(t.page + '/')),
    show: (tab) => tab.repo === S.project?.repo && S.pages.some((p) => p.slug === tab.page) && (setPage(tab.page), true),
    pages: () => S.project && { repo: S.project.repo, name: S.project.name, pages: S.pages.map((p) => ({ slug: p.slug, title: p.title, icon: p.icon, live: isLivePage(p) })) },
  });
  on('working', () => renderTabs());
  on('state page', async () => {
    if (!S.project) return;
    ready ||= loadTabs();
    await ready;
    if (settle() !== false) renderTabs();
  });
}
