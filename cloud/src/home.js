import { accessReady } from './access.js';
import { accounts, page, userOf } from './auth.js';

/**
 * The relay's front page. Signed in, it lists your projects, the private copy
 * of every project your Taste keeps here and the ones you shared, then the
 * projects others shared with you. Signed out, it offers to sign in.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `<style>
body{max-width:560px;margin:12vh auto}
h2{font-size:13px;font-weight:600;margin:28px 0 4px;color:GrayText}
ul{list-style:none;margin:0;padding:0}
li a{display:flex;gap:12px;align-items:baseline;padding:10px 8px;margin:0 -8px;border-radius:6px;color:inherit;text-decoration:none}
li a:hover{background:color-mix(in srgb,currentColor 6%,transparent)}
li a:focus-visible{outline:2px solid #2468f2;outline-offset:-2px}
li .name{flex:1;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
li .who{font-size:12px;color:GrayText;white-space:nowrap}
.me{display:flex;gap:12px;align-items:baseline;justify-content:space-between;margin:-4px 0 20px;font-size:12px;color:GrayText}
.me button{font:inherit;color:inherit;background:none;border:0;padding:0;text-decoration:underline;cursor:pointer}
.me button:hover{color:CanvasText}
.me button:focus-visible{outline:2px solid #2468f2;outline-offset:2px}
.empty{font-size:13px;color:GrayText;margin:8px 0}
</style>`;

function who(r) {
  if (r.role !== 'owner') return esc(r.owner ? `${r.owner} · ${r.role === 'edit' ? 'can edit' : 'can comment'}` : r.role);
  if (r.open) return 'Anyone with the link';
  return r.people ? `Shared with ${r.people} ${r.people === 1 ? 'person' : 'people'}` : 'Only you';
}

const list = (rows, empty) => (rows.length ? `<ul>${rows.map((r) => `<li><a href="${esc(r.link)}"><span class="name">${esc(r.name || 'Untitled')}</span><span class="who">${who(r)}</span></a></li>`).join('')}</ul>` : `<p class="empty">${empty}</p>`);

export async function home(request, env) {
  const user = await userOf(request, env);
  if (!user) {
    const signIn = accessReady(env) || env.AUTH_DEV === '1';
    return page('Taste', signIn ? '<p>Sign in to see your projects and the ones shared with you.</p><a class="btn" href="/auth?to=%2F">Sign in</a>' : '<p>Taste relay. Open a link someone shared from Taste.</p>');
  }
  const rooms = await accounts(env).rooms(user.email);
  const mine = rooms.filter((r) => r.role === 'owner');
  const theirs = rooms.filter((r) => r.role !== 'owner');
  const body = `${STYLE}<div class="me"><span>${esc(user.name || user.email)} · ${esc(user.email)}</span><form method="post" action="/account/out?to=%2F"><button>Sign out</button></form></div>
${list(mine, 'Your projects appear here once Taste keeps their cloud copy: turn on Cloud copies in Taste’s Settings › Account.')}
${theirs.length ? `<h2>Shared with you</h2>${list(theirs, '')}` : ''}`;
  return page('Your projects', body);
}
