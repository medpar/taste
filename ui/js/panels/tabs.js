import { S, isLivePage, on, setPage } from '../store.js';
import { T, closeTab, initTabBar, loadTabs, renderTabs, same, saveTabs, stepTab } from '../tabbar.js';

/**
 * The canvas's side of the tab row (`../tabbar.js`): opening a page here,
 * from the left panel, a comment or a search, gives it a tab; tabs of this
 * project follow renames and leave with deleted pages.
 */

export { closeTab, stepTab };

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
    // Beside the tab that was on screen, which may be another project's.
    const at = T.tabs.findIndex((t) => same(t, T.active));
    T.tabs.splice(at < 0 ? T.tabs.length : at + 1, 0, describe(pages.get(now.page)));
  }
  T.active = now;
  if (JSON.stringify([T.tabs, T.active]) !== before) saveTabs();
}

export function initTabs() {
  let ready = null;
  initTabBar(document.getElementById('tabs'), {
    here,
    busy: (t) => t.repo === S.project?.repo && S.working.some((id) => id.startsWith(t.page + '/')),
    show: (tab) => tab.repo === S.project?.repo && S.pages.some((p) => p.slug === tab.page) && (setPage(tab.page), true),
    pages: () => S.project && { repo: S.project.repo, name: S.project.name, pages: S.pages.map((p) => ({ slug: p.slug, title: p.title, icon: p.icon, live: isLivePage(p) })) },
  });
  on('working', () => renderTabs());
  on('state page', async () => {
    if (!S.project) return;
    ready ||= loadTabs();
    await ready;
    settle();
    renderTabs();
  });
}
