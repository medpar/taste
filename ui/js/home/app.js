import { attempt, dialog, h, mount, toast } from '../dom.js';
import { icon } from '../icons.js';
import { initTips } from '../tips.js';
import { api } from './api.js';
import { cards, openDesign, rows } from './designs.js';
import { chosen, pickBar, removePicked } from './bulk.js';
import { initPick, picking, showing } from './select.js';
import { isNative, post } from './native.js';
import { settings } from './settings.js';
import { accountButton, refreshShared, sharedView } from './account.js';
import { loadAccount } from '../account.js';
import { initTabBar, loadTabs, renderTabs } from '../tabbar.js';

/**
 * The dashboard: every design opened on this computer, the archive, and
 * settings. The view lives in the URL's hash, so the browser's back works.
 */

const state = { designs: [], version: '', store: '~/.taste', query: '', loaded: false };
const VIEW_KEY = 'taste.home.view';
let layout = localStorage.getItem(VIEW_KEY) || 'grid';

const view = () => (['archive', 'shared', 'settings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'recents');

let lastLoad = 0;

async function load() {
  lastLoad = Date.now();
  const r = await attempt(() => api('GET', '/api/home'));
  if (r) Object.assign(state, r, { loaded: true });
  render();
}

function pathDialog(create) {
  const input = h('input.input', { placeholder: '/Users/you/code/my-app', 'aria-label': 'Project folder', spellcheck: false });
  const go = async () => {
    const path = input.value.trim();
    if (!path) return input.focus();
    const r = await attempt(() => api('POST', '/api/home/designs', { path, create }));
    if (!r) return;
    close();
    await load();
    openDesign(state.designs.find((d) => d.repo === r.repo) || { repo: r.repo });
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  const { close } = dialog(
    create ? 'New design' : 'Open a project',
    h('p', {}, create ? 'The folder of the project to design for. Taste adds a taste folder to it, which you commit with your code.' : 'The folder of a project that already has a taste folder.'),
    input,
    h('div.dialog-actions', {}, h('button.btn.btn-line', { onclick: () => close() }, 'Cancel'), h('button.btn.btn-solid', { onclick: go }, create ? 'Create' : 'Open')),
  );
}

const newDesign = () => (isNative() ? post({ type: 'choose', create: true }) : pathDialog(true));
const openProject = () => (isNative() ? post({ type: 'choose', create: false }) : pathDialog(false));

function side() {
  const live = state.designs.filter((d) => !d.archived);
  const nav = (id, label, glyph, count) =>
    h('button.home-nav', { 'aria-current': view() === id ? 'page' : null, onclick: () => (location.hash = id) }, icon(glyph), h('span', {}, label), count != null ? h('small', {}, String(count)) : null);
  let searchTimer = 0;
  const search = h('input.input', {
    type: 'search',
    placeholder: 'Search designs',
    'aria-label': 'Search designs',
    value: state.query,
    oninput: (e) => {
      state.query = e.target.value;
      if (view() === 'settings') location.hash = 'recents';
      if (state.designs.length > 40) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(renderMain, 50);
      } else renderMain();
    },
  });
  return [
    h('div.home-brand', {}, h('img', { src: '/ui/icon.svg', alt: '' }), 'Taste'),
    accountButton(render),
    h('div.home-search', {}, icon('search', 14), search),
    nav('recents', 'Recents', 'clock', live.length),
    nav('archive', 'Archive', 'archive', state.designs.length - live.length || null),
    nav('shared', 'Shared with you', 'users'),
    nav('settings', 'Settings', 'settings'),
    h('div.home-foot', {}, h('a', { href: 'https://medpar.github.io/taste/docs', target: '_blank', rel: 'noopener' }, 'Docs'), h('a', { href: 'https://github.com/medpar/taste', target: '_blank', rel: 'noopener' }, 'GitHub'), h('span', {}, state.version ? `v${state.version}` : '')),
  ];
}

function head(title, withTools) {
  const seg = h(
    'div.seg',
    { role: 'group', 'aria-label': 'Show as' },
    [
      ['grid', 'Grid'],
      ['list', 'List'],
    ].map(([id, label]) => h('button', { 'aria-pressed': String(layout === id), 'aria-label': label, title: label, onclick: () => (localStorage.setItem(VIEW_KEY, (layout = id)), renderMain()) }, icon(id, 14))),
  );
  return h(
    'header.home-head',
    {},
    h('h1', {}, title),
    withTools === 'view' ? seg : withTools ? [seg, h('button.btn.btn-line', { title: isNative() ? 'Open a project  ⌘O' : 'Open a project', onclick: openProject }, 'Open…'), h('button.btn.btn-solid', { title: isNative() ? 'New design  ⌘N' : 'New design', onclick: newDesign }, icon('plus', 14), 'New design')] : null,
  );
}

function empty(archive) {
  if (state.query) return h('div.home-empty', {}, h('h2', {}, `Nothing matches “${state.query}”`), h('p', {}, 'Search looks at the names and folders of your designs.'));
  if (archive) return h('div.home-empty', {}, h('h2', {}, 'Nothing archived'), h('p', {}, 'Archive a design to take it off your recents without touching its files.'));
  return h(
    'div.home-empty',
    {},
    h('h2', {}, 'Start your first design'),
    h('p', {}, 'Pick the folder of a project. Taste adds a taste folder to it, where your screens, comments and tokens live as files your agents can read.'),
    h('div', { style: { display: 'flex', gap: '8px' } }, h('button.btn.btn-solid', { onclick: newDesign }, 'New design'), h('button.btn.btn-line', { onclick: openProject }, 'Open a project')),
  );
}

let shown = []; // the designs on screen, which the picking bar acts on

/** The list's header, or the picking bar in its place while designs are picked. */
function listHead() {
  const archive = view() === 'archive';
  return picking() ? pickBar(shown, load, archive) : head(archive ? 'Archive' : 'Recents', archive ? 'view' : true);
}

function renderMain() {
  const main = document.getElementById('main');
  const v = view();
  shown = [];
  if (v === 'settings' || v === 'shared') showing(shown);
  main.classList.toggle('is-picking', false);
  if (v === 'settings') return mount(main, head('Settings', false), h('div.home-body', {}, settings(state, render)));
  if (v === 'shared') return mount(main, head('Shared with you', false), h('div.home-body', {}, sharedView(render)));
  const q = state.query.trim().toLowerCase();
  shown = state.designs.filter((d) => !!d.archived === (v === 'archive') && (!q || `${d.name} ${d.repo}`.toLowerCase().includes(q)));
  showing(shown);
  main.classList.toggle('is-picking', picking());
  const body = !state.loaded ? null : shown.length ? (layout === 'list' ? rows(shown, load) : cards(shown, load)) : empty(v === 'archive');
  mount(main, listHead(), h('div.home-body', {}, body));
}

function render() {
  mount(document.getElementById('side'), ...side());
  renderMain();
}

addEventListener('hashchange', () => (view() === 'shared' && refreshShared(), render()));
addEventListener('taste-home-reload', load);
initPick({ change: () => document.querySelector('#main > .home-head')?.replaceWith(listHead()), remove: () => removePicked(chosen(shown), load) });
// Coming back to the window (from a canvas, say) shows what changed meanwhile, throttled to avoid redundant scans.
addEventListener('focus', () => state.loaded && Date.now() - lastLoad > 3000 && (load(), loadTabs().then(renderTabs)));
initTabBar(document.getElementById('tabs'), { here: () => null });
loadTabs().then(renderTabs);
initTips();
load().catch((e) => toast(e.message, { error: true }));
loadAccount(true).then(render);
