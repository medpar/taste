import { svg } from '../../ui/js/icons.js';

/**
 * The markup of the relay's front page. It is Taste's own dashboard (the page
 * the Mac app opens on), drawn with the same stylesheets: the column on the
 * left with your account, search and the two lists, and the projects as
 * cards or rows on the right. `home.js` gathers what it shows.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
const initials = (name) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
const DOCS = 'https://medpar.github.io/taste/docs/sharing#cloud-copies';
const ROLE = { edit: 'Can edit', comment: 'Can comment' };

export function ago(iso, now = Date.now()) {
  const s = (now - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Who can open a project: for yours, who you shared it with; for theirs, what your link may do. */
function access(r) {
  if (r.role !== 'owner') return ROLE[r.role] || r.role;
  if (r.open) return 'Anyone with the link';
  return r.people ? `Shared with ${r.people} ${r.people === 1 ? 'person' : 'people'}` : 'Only you';
}

const size = (r) => (r.screens ? n(r.screens, 'screen') : r.pages ? n(r.pages, 'page') : null);

function meta(r, list) {
  if (!r.ready) return 'On its way: it appears once its owner’s Taste uploads it';
  const parts = [
    r.role !== 'owner' ? r.owner : null,
    !list && r.edited ? `Edited ${ago(r.edited)}` : null,
    size(r),
    r.comments ? n(r.comments, 'open comment') : null,
    // In the grid, yours say who else can open them; "Only you" goes without saying.
    !list && r.role === 'owner' && (r.open || r.people) ? access(r) : null,
  ];
  return parts.filter(Boolean).join(' · ');
}

/** The cover: the project's initial, and over it the thumbnail, which leaves if it does not load. */
const cover = (r) =>
  `<div class="card-cover"><div class="card-blank" aria-hidden="true">${esc(initials(r.name || 'Untitled').slice(0, 1))}</div>${r.cover ? `<img src="${esc(r.link + r.cover)}" alt="" loading="lazy" draggable="false" data-cover>` : ''}</div>`;

const search = (r) => esc(`${r.name || 'Untitled'} ${r.owner || ''}`.toLowerCase());

const card = (r) =>
  `<div class="card" role="listitem" data-q="${search(r)}"><a class="card-open" href="${esc(r.link)}" title="Open ${esc(r.name || 'Untitled')}">${cover(r)}<div class="card-text"><div class="card-name">${esc(r.name || 'Untitled')}</div><div class="card-meta">${esc(meta(r, false))}</div></div></a></div>`;

const row = (r) =>
  `<a class="list-row" role="listitem" href="${esc(r.link)}" data-q="${search(r)}">${cover(r)}<div><div class="card-name">${esc(r.name || 'Untitled')}</div><div class="card-meta">${esc(meta(r, true))}</div></div><span class="list-path">${esc(access(r))}</span><span class="list-when">${r.edited ? esc(ago(r.edited)) : ''}</span><span></span></a>`;

function projects(id, rows, empty) {
  const body = rows.length
    ? `<div class="cards" role="list">${rows.map(card).join('')}</div>
<div class="list" role="list"><div class="list-row list-head" aria-hidden="true"><span></span><span>Name</span><span>Access</span><span>Edited</span><span></span></div>${rows.map(row).join('')}</div>
<div class="home-empty relay-none" hidden><h2></h2><p>Search looks at the names of projects and who shared them.</p></div>`
    : `<div class="home-empty">${empty}</div>`;
  return `<div class="home-body" data-view="${id}"${id === 'yours' ? '' : ' hidden'}>${body}</div>`;
}

const STYLE = `<style>
.relay{height:100%}
.relay [hidden]{display:none!important}
.relay a{text-decoration:none}
.relay a:not(.btn){color:inherit}
.relay .home-account,.relay .home-account:hover{background:none}
.relay .home-account b,.relay .home-account small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.relay .home-foot form{margin-left:auto}
.relay .home-foot button{padding:4px 6px;border-radius:5px;color:var(--ink-2)}
.relay .home-foot button:hover{background:var(--chrome-2);color:var(--ink)}
.relay .home-foot button:focus-visible{outline:2px solid var(--select);outline-offset:-2px}
.relay .home-empty a{color:var(--select)}
.relay-grid .list,.relay-list .cards{display:none}
.relay-gate{display:flex;flex-direction:column;align-items:flex-start;gap:10px;max-width:380px;margin:18vh auto 0;padding:0 24px}
.relay-gate h1{margin:6px 0 0;font-size:15px;font-weight:600}
.relay-gate p{margin:0 0 6px;line-height:1.5;color:var(--ink-2)}
.relay-gate .home-brand{padding:0}
@media (max-width:640px){
.relay{grid-template-rows:auto minmax(0,1fr)}
.relay .home-side{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:4px;padding:8px 12px;border-right:0;border-bottom:1px solid var(--line)}
.relay .home-brand{margin-right:4px;padding:0 4px}
.relay .home-account,.relay .home-foot a{display:none}
.relay .home-nav{width:auto}
.relay .home-nav small{display:none}
.relay .home-search{order:9;flex:1 1 160px;margin:4px 0 0}
.relay .home-foot{order:10;margin:4px 0 0}
}
</style>`;

const HEAD = (title) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${esc(title)}</title>
<link rel="icon" href="/ui/icon.svg"><link rel="stylesheet" href="/ui/css/theme.css"><link rel="stylesheet" href="/ui/css/controls.css"><link rel="stylesheet" href="/ui/css/account.css"><link rel="stylesheet" href="/ui/css/home.css">${STYLE}</head>`;

/**
 * Search, grid or list, and which list shows: the page works without it, on
 * your projects as cards. The view lives in the address's hash, so the
 * browser's back works, and the layout is remembered, as in Taste.
 */
const script = (nonce) => `<script type="module" nonce="${nonce}">
for (const img of document.querySelectorAll('[data-cover]')) {
  const gone = () => img.remove();
  img.addEventListener('error', gone);
  if (img.complete && !img.naturalWidth && img.currentSrc) gone();
}
const KEY = 'taste.home.view';
const root = document.querySelector('.relay');
const title = document.querySelector('.home-head h1');
const input = document.querySelector('.home-search input');
const view = () => (location.hash === '#shared' ? 'shared' : 'yours');
const setLayout = (id) => {
  root.classList.toggle('relay-grid', id === 'grid');
  root.classList.toggle('relay-list', id === 'list');
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.layout === id));
};
const filter = () => {
  const q = input.value.trim().toLowerCase();
  for (const body of document.querySelectorAll('[data-view]')) {
    let shown = 0;
    for (const el of body.querySelectorAll('[data-q]')) {
      const hit = !q || el.dataset.q.includes(q);
      el.hidden = !hit;
      if (hit && el.classList.contains('card')) shown++;
    }
    const none = body.querySelector('.relay-none');
    if (none) {
      none.hidden = !!shown;
      none.querySelector('h2').textContent = 'Nothing matches “' + input.value.trim() + '”';
      for (const el of body.querySelectorAll('.cards, .list')) el.style.display = shown ? '' : 'none';
    }
  }
};
const show = () => {
  const v = view();
  for (const body of document.querySelectorAll('[data-view]')) body.hidden = body.dataset.view !== v;
  for (const a of document.querySelectorAll('.home-nav')) a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  title.textContent = v === 'shared' ? 'Shared with you' : 'Your projects';
  document.title = title.textContent + ': Taste';
};
for (const b of document.querySelectorAll('.seg button')) b.addEventListener('click', () => (localStorage.setItem(KEY, b.dataset.layout), setLayout(b.dataset.layout)));
input.addEventListener('input', filter);
addEventListener('hashchange', show);
setLayout(localStorage.getItem(KEY) === 'list' ? 'list' : 'grid');
show();
filter();
</script>`;

const face = (u) => `<span class="face" style="--c: ${esc(u.color || 'var(--chrome-3)')}; --s: 24px" aria-hidden="true">${u.pic ? `<img src="${esc(u.pic)}" alt="" referrerpolicy="no-referrer">` : esc(initials(u.name || u.email))}</span>`;

/** Signed in: your projects and the ones shared with you, `rows` from home.js. `nonce` lets its script run. */
export function dashboard(user, mine, theirs, nonce) {
  const nav = (id, label, glyph, count) => `<a class="home-nav" href="#${id}"${id === 'yours' ? ' aria-current="page"' : ''}>${svg(glyph)}<span>${label}</span><small>${count || ''}</small></a>`;
  const seg = `<div class="seg" role="group" aria-label="Show as">${[
    ['grid', 'Grid'],
    ['list', 'List'],
  ]
    .map(([id, label]) => `<button type="button" data-layout="${id}" aria-pressed="${id === 'grid'}" aria-label="${label}" title="${label}">${svg(id, 14)}</button>`)
    .join('')}</div>`;
  return `${HEAD('Your projects: Taste')}<body>
<div class="home relay relay-grid">
<nav class="home-side" aria-label="Your projects">
<div class="home-brand"><img src="/ui/icon.svg" alt="">Taste</div>
<div class="home-account">${face(user)}<span><b>${esc(user.name || user.email)}</b><small>${esc(user.email)}</small></span></div>
<div class="home-search">${svg('search', 14)}<input class="input" type="search" placeholder="Search projects" aria-label="Search projects" spellcheck="false"></div>
${nav('yours', 'Your projects', 'folder', mine.length)}
${nav('shared', 'Shared with you', 'users', theirs.length)}
<div class="home-foot"><a href="https://medpar.github.io/taste/docs" target="_blank" rel="noopener">Docs</a><a href="https://github.com/medpar/taste" target="_blank" rel="noopener">GitHub</a><form method="post" action="/account/out?to=%2F"><button>Sign out</button></form></div>
</nav>
<main class="home-main">
<header class="home-head"><h1>Your projects</h1>${seg}</header>
${projects('yours', mine, `<h2>No projects here yet</h2><p>Your projects appear here once Taste keeps their cloud copy: turn on Cloud copies in Taste’s Settings › Account. Projects you share appear here too.</p><p><a href="${DOCS}" target="_blank" rel="noopener">How cloud copies work</a></p>`)}
${projects('shared', theirs, '<h2>Nothing shared with you yet</h2><p>When someone invites your email to a project, it appears here.</p>')}
</main>
</div>
${script(nonce)}
</body></html>`;
}

/** Signed out: what the relay is, and a way in when it has sign-in. */
export function gate(signIn) {
  const body = signIn
    ? '<h1>Sign in to see your projects</h1><p>Your projects and the ones shared with you, on any computer. There is no password: you get a code by email.</p><a class="btn btn-solid" href="/auth?to=%2F">Sign in</a>'
    : '<h1>Taste relay</h1><p>Open a link someone shared from Taste.</p>';
  return `${HEAD('Taste')}<body><div class="relay"><div class="relay-gate"><div class="home-brand"><img src="/ui/icon.svg" alt="">Taste</div>${body}</div></div></body></html>`;
}
