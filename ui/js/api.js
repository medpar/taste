import { S, emit, page } from './store.js';

/** When this canvas last wrote a file, so its own changes are not shown as an agent's. */
export let wroteAt = 0;

export async function api(method, path, body) {
  if (method !== 'GET') wroteAt = Date.now();
  const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${method} ${path} failed`);
  return data;
}

/** Loads the whole canvas state. It is small, so every change reloads it rather than patching. */
export async function load() {
  const d = await api('GET', '/api/state');
  Object.assign(S, { project: d.project, pages: d.pages, comments: d.comments, sources: d.sources, chrome: d.chrome, tokenInfo: d.tokens, syncedAt: d.syncedAt, components: d.components || [], working: d.working || [], agent: d.agent || null });
  if (!page()) {
    // A tab of another project opens this canvas on its page with ?page=.
    const asked = new URLSearchParams(location.search).get('page');
    if (asked) history.replaceState(null, '', location.pathname + location.hash);
    let saved = null;
    try {
      saved = localStorage.getItem(`taste.page.${d.project.root}`);
    } catch {}
    S.page = [asked, saved].map((s) => d.pages.find((p) => p.slug === s)?.slug).find(Boolean) || d.pages[0]?.slug || null;
  }
  S.sel = S.sel.filter((id) => d.pages.some((p) => p.items.some((i) => i.id === id)));
  if (S.comment && !d.comments.some((c) => c.id === S.comment)) S.comment = null;
  document.title = `${d.project.name}: Taste`;
  emit('state');
}

let timer = null;
const reload = () => {
  clearTimeout(timer);
  // A drag in progress holds the items it moves; wait for it to end.
  timer = setTimeout(() => (S.busy ? reload() : load().catch(() => {})), S.busy ? 200 : 60);
};

/** Listens for file changes. The canvas follows whatever an agent writes, without a refresh. */
export function connect() {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'change') {
      reload();
      if (m.frames) emit('frames', m.frames);
      if (m.tokens) emit('tokens-changed');
    } else if (m.type === 'shot') emit('shot', m);
    else if (m.type === 'working') {
      S.working = m.ids || [];
      emit('working');
    } else if (m.type === 'focus') emit('agent-focus', m);
    else if (m.type === 'agent') {
      S.agent = m.agent;
      emit('agent');
    }
  };
  es.onopen = reload;
}

export async function upload(file, { page: slug, x, y, w, h }) {
  const q = new URLSearchParams({ page: slug, name: file.name || '', ...(x != null ? { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : {}) });
  wroteAt = Date.now();
  const r = await fetch(`/api/upload?${q}`, { method: 'POST', headers: { 'content-type': file.type || 'image/png' }, body: file });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

let selTimer = null;
/** Tells the server what is selected, so `taste selection` can answer an agent. */
export function publishSelection() {
  clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    const el = S.element;
    api('PUT', '/api/selection', {
      items: S.sel,
      comment: S.comment,
      element: el ? { item: el.item, selector: el.anchor.selector, line: el.anchor.line, describe: `<${el.anchor.tag}${el.anchor.classes ? '.' + el.anchor.classes.split(' ').slice(0, 2).join('.') : ''}>${el.anchor.text ? ` "${el.anchor.text}"` : ''}${el.anchor.component ? ` in ${el.anchor.component}` : ''}` } : null,
    }).catch(() => {});
  }, 200);
}
