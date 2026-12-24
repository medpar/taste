import { S, emit, page } from './store.js';
import { CLOUD, me } from './cloud.js';
import { joinRoom } from './collab/presence.js';

/** In a shared copy every request says who makes it, so comments carry the right name. */
const who = () => (CLOUD ? { 'x-taste-name': encodeURIComponent(me().name || 'Guest') } : {});

/** When this canvas last wrote a file, so its own changes are not shown as an agent's. */
export let wroteAt = 0;

export async function api(method, path, body) {
  if (method !== 'GET' && path !== '/api/selection') wroteAt = Date.now();
  const r = await fetch(path, { method, headers: { ...who(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${method} ${path} failed`);
  return data;
}

let loadSeq = 0;
let inFlight = null;
let reloadQueued = false;

/** Loads the whole canvas state, coalescing concurrent refreshes and dropping out-of-order answers. */
export function load() {
  if (inFlight) {
    reloadQueued = true;
    return inFlight;
  }
  const seq = ++loadSeq;
  inFlight = (async () => {
    try {
      const d = await api('GET', '/api/state');
      if (seq !== loadSeq) return;
      Object.assign(S, {
        project: d.project,
        pages: d.pages,
        comments: d.comments,
        sources: d.sources,
        chrome: d.chrome,
        tokenInfo: d.tokens,
        syncedAt: d.syncedAt,
        live: d.live || null,
        components: d.components || [],
        working: d.working || [],
        // The relay has no agents: a shared copy hears of them from its room.
        agent: CLOUD ? S.agent : d.agent || null,
        tasks: d.tasks || [],
        agents: d.agents || [],
      });
      if (!page()) {
        // A tab of another project opens this canvas on its page with ?page=.
        const query = new URLSearchParams(location.search);
        const asked = query.get('page');
        query.delete('page');
        if (asked) history.replaceState(null, '', location.pathname + (query.size ? `?${query}` : '') + location.hash);
        let saved = null;
        try {
          saved = localStorage.getItem(`taste.page.${d.project.root}`);
        } catch {}
        S.page = [asked, saved].map((s) => d.pages.find((p) => p.slug === s)?.slug).find(Boolean) || d.pages[0]?.slug || null;
      }
      if (S.sel.length) {
        const valid = new Set();
        for (const p of d.pages) for (const i of p.items) valid.add(i.id);
        S.sel = S.sel.filter((id) => valid.has(id));
      }
      if (S.comment && !d.comments.some((c) => c.id === S.comment)) S.comment = null;
      document.title = `${d.project.name}: Taste`;
      emit('state');
    } finally {
      inFlight = null;
      if (reloadQueued) {
        reloadQueued = false;
        load().catch(() => {});
      }
    }
  })();
  return inFlight;
}

let timer = null;
let loadedAt = 0;
// On a shared copy each load is a request to the relay, which has a daily limit:
// the first change shows at once, and a burst of them (an agent writing) once a second.
const GAP = CLOUD ? 1000 : 0;
const reload = () => {
  clearTimeout(timer);
  const wait = Math.max(60, loadedAt + GAP - Date.now());
  // A drag in progress holds the items it moves; wait for it to end.
  timer = setTimeout(() => (S.busy ? reload() : ((loadedAt = Date.now()), load().catch(() => {}))), S.busy ? 200 : wait);
};

/**
 * A shared copy in a tab nobody looks at waits: what changed meanwhile is
 * gathered in one change, for when the tab is seen again.
 */
let missed = null;
function later(m) {
  if (!CLOUD || !document.hidden || m.type !== 'change') return false;
  const all = m.frames === 'all' || missed?.frames === 'all';
  const frames = all ? 'all' : [...new Set([...(missed?.frames || []), ...(m.frames || [])])];
  missed = { type: 'change', tokens: m.tokens || missed?.tokens, ...(all || frames.length ? { frames } : {}) };
  return true;
}
if (CLOUD)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !missed) return;
    const m = missed;
    missed = null;
    heard(m);
  });

const sameWork = (a, b) => JSON.stringify(a, (k, v) => (k === 'step' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'step' ? undefined : v));

/** What the canvas hears: a file changed, an agent works, a thumbnail is ready. */
function heard(m) {
  if (later(m)) return;
  if (m.type === 'change') {
    reload();
    if (m.frames) emit('frames', m.frames);
    if (m.tokens) emit('tokens-changed');
  } else if (m.type === 'shot') emit('shot', m);
  else if (m.type === 'working') {
    const now = m.ids || [];
    const done = S.working.filter((id) => !now.includes(id));
    S.working = now;
    emit('working');
    if (done.length) emit('working-done', done);
  } else if (m.type === 'task') emit('task', m);
  else if (m.type === 'focus') emit('agent-focus', m);
  else if (m.type === 'agent') {
    // Only another step: what shows it changes in place, and nothing is drawn again under the pointer.
    const step = sameWork(S.agent, m.agent);
    S.agent = m.agent;
    emit(step ? 'agent-step' : 'agent');
  } else if (m.type === 'live') {
    S.live = m.live;
    emit('live');
  } else if (m.type === 'share') emit('share', m.share);
}

/** Listens for file changes. The canvas follows whatever an agent writes, without a refresh. A shared copy hears them from its room. */
export function connect() {
  if (CLOUD) return joinRoom(CLOUD.link + 'ws', heard);
  const es = new EventSource('/api/events');
  let opened = false;
  es.onmessage = (e) => heard(JSON.parse(e.data));
  // Initial connect immediately follows boot's load(); only reload on reconnects.
  es.onopen = () => {
    if (opened) reload();
    opened = true;
  };
  addEventListener('pagehide', () => es.close(), { once: true });
}

export async function upload(file, { page: slug, x, y, w, h }) {
  const q = new URLSearchParams({ page: slug, name: file.name || '', ...(x != null ? { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : {}) });
  wroteAt = Date.now();
  const r = await fetch(`/api/upload?${q}`, { method: 'POST', headers: { ...who(), 'content-type': file.type || 'image/png' }, body: file });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

/** Stores a file pasted or dropped on a comment; the comment then carries the record this returns. */
export async function attachFile(file) {
  const r = await fetch(`/api/comments/files?${new URLSearchParams({ name: file.name || '' })}`, { method: 'POST', headers: { ...who(), 'content-type': file.type || 'application/octet-stream' }, body: file });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'The file did not upload.');
  return data;
}

let selTimer = null;
/** Tells the server what is selected, so `taste selection` can answer an agent. */
export function publishSelection() {
  if (CLOUD) return;
  clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    const el = S.element;
    api('PUT', '/api/selection', {
      items: S.sel,
      comment: S.comment,
      element: el
        ? {
            item: el.item,
            selector: el.anchor.selector,
            line: el.anchor.line,
            describe: `<${el.anchor.tag}${el.anchor.classes ? '.' + el.anchor.classes.split(' ').slice(0, 2).join('.') : ''}>${el.anchor.text ? ` "${el.anchor.text}"` : ''}${el.anchor.component ? ` in ${el.anchor.component}` : ''}`,
          }
        : null,
    }).catch(() => {});
  }, 200);
}
