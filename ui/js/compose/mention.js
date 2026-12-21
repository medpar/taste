import { api } from '../api.js';
import { CLOUD } from '../cloud.js';
import { h } from '../dom.js';
import { S, isFrame, item } from '../store.js';
import * as frames from '../canvas/frames.js';
import { keepLive } from '../canvas/stage.js';

/**
 * @mentions in a comment box: typing @ lists what the comment can point at,
 * the elements of its screen first, then screens, pages, components, tokens
 * and other designs, narrowed as you type. Picking one writes `@Name` into
 * the text and keeps a small record of what it is, so the agent knows.
 */

const KIND = { element: 'Element', screen: 'Screen', reference: 'Reference', page: 'Page', component: 'Component', token: 'Token', canvas: 'Design' };
const ORDER = ['element', 'screen', 'page', 'component', 'reference', 'token', 'canvas'];

let tokens = null;
let canvases = null;
const once = (p) => p.catch(() => []);
const loadTokens = () => (tokens ??= once(api('GET', '/api/tokens').then((r) => r.tokens || [])));
const loadCanvases = () => (canvases ??= CLOUD ? Promise.resolve([]) : once(api('GET', '/api/canvases').then((r) => r.canvases || [])));

const short = (s, n = 36) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

/** The elements of one screen worth naming: text, named layers and components. */
async function elementsOf(id) {
  const it = id && item(id);
  if (!it || !isFrame(it)) return [];
  keepLive(id);
  const t = await frames.tree(id).catch(() => null);
  const out = [];
  for (const n of t?.nodes || []) {
    const named = n.k === 'component' || !/^[a-z][a-z0-9-]*(\.|$)/.test(n.n);
    if (!n.t && !named) continue;
    const label = short(n.k === 'text' && n.t ? n.t : n.n);
    out.push({ kind: 'element', label, item: id, i: n.i, hint: n.k === 'text' && named ? n.n : n.k === 'component' ? 'component' : '' });
    if (out.length >= 400) break;
  }
  return out;
}

/** Everything a comment on `id` can mention. */
async function sources(id) {
  const out = [];
  for (const p of S.pages) {
    out.push({ kind: 'page', label: p.title, id: p.slug });
    for (const it of p.items) out.push({ kind: isFrame(it) ? 'screen' : 'reference', label: it.title, id: it.id, hint: p.title, here: it.id === id });
  }
  for (const c of S.components || []) out.push({ kind: 'component', label: c.name, id: c.name, file: c.file });
  const [els, toks, cvs] = await Promise.all([elementsOf(id), loadTokens(), loadCanvases()]);
  for (const t of toks) out.push({ kind: 'token', label: t.name.replace(/^--/, ''), id: t.name, hint: typeof t.value === 'string' ? short(t.value, 24) : '', also: `${t.group || ''} ${t.type || ''} ${t.description || ''}` });
  for (const c of cvs) out.push({ kind: 'canvas', label: c.name, id: c.id });
  return [...els, ...out];
}

/** Best matches first: a label that starts with the query, then a word that does, then anywhere. */
function rank(all, q) {
  q = q.toLowerCase();
  const scored = [];
  for (const x of all) {
    const l = x.label.toLowerCase();
    const at = q ? l.indexOf(q) : 0;
    let s = !q ? 0 : at === 0 ? 0 : at > 0 && /[\s\-_/.]/.test(l[at - 1]) ? 1 : at > 0 ? 2 : `${x.hint || ''} ${x.also || ''}`.toLowerCase().includes(q) ? 3 : -1;
    if (s < 0) continue;
    if (x.here) s -= 0.5;
    scored.push([s * 10 + ORDER.indexOf(x.kind), x]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  if (q) return scored.slice(0, 8).map((x) => x[1]);
  // With nothing typed yet, a few of each kind, this screen's own elements first.
  const per = {};
  return scored.map((x) => x[1]).filter((x) => (per[x.kind] = (per[x.kind] || 0) + 1) <= (x.kind === 'element' ? 4 : 2)).slice(0, 10);
}

/** The @word being typed before the caret, or null. */
function typing(text, caret) {
  const before = text.slice(0, caret);
  const m = /(^|[\s(])@([^\s@]{0,40}(?: [^\s@]{1,20}){0,2})$/.exec(before);
  return m ? { from: before.length - m[2].length - 1, q: m[2] } : null;
}

/**
 * Wires @mentions into a textarea. `screen()` says which screen the comment
 * is about. Its keydown listener must be added before the box's own, so
 * Enter and Escape choose in the list instead of sending the comment.
 */
export function mentions(text, { screen = () => null, kept = { refs: [], pending: [] } } = {}) {
  let pop = null;
  let list = [];
  let at = 0;
  let found = null;
  let all = null;
  let loading = null;
  const prefetch = () => (loading ??= sources(screen()).then((got) => (all = got)));

  const close = () => {
    pop?.remove();
    pop = null;
    found = null;
  };

  const place = () => {
    if (!pop) return;
    const r = text.getBoundingClientRect();
    const below = innerHeight - r.bottom > 240;
    pop.style.left = `${Math.round(Math.min(r.left, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = below ? `${Math.round(r.bottom + 4)}px` : '';
    pop.style.bottom = below ? '' : `${Math.round(innerHeight - r.top + 4)}px`;
  };

  const draw = () => {
    if (!list.length) {
      // Past a space, no match means the @ was just a word: the list gets out of the way.
      if (all && found.q.includes(' ')) return close();
      pop.replaceChildren(h('div.mention-empty', {}, all ? 'Nothing by that name' : 'Looking…'));
    } else
      pop.replaceChildren(
        ...list.map((x, i) =>
          h(
            'div.mention-row',
            { role: 'option', id: `mention-${i}`, 'aria-selected': i === at ? 'true' : 'false', class: i === at ? 'is-current' : '', onpointerdown: (e) => (e.preventDefault(), choose(x)), onpointermove: () => at !== i && ((at = i), draw()) },
            h('span.mention-label', {}, x.label),
            h('span.mention-kind', {}, x.hint ? `${KIND[x.kind]} · ${x.hint}` : KIND[x.kind]),
          ),
        ),
      );
    text.setAttribute('aria-activedescendant', list.length ? `mention-${at}` : '');
    place();
  };

  async function update() {
    found = typing(text.value, text.selectionStart);
    if (!found || text.selectionStart !== text.selectionEnd) return close();
    if (!pop) {
      pop = h('div.mention-pop', { role: 'listbox', 'aria-label': 'Mention' });
      document.body.append(pop);
    }
    if (!all) {
      list = [];
      draw();
      await prefetch();
      found = pop ? typing(text.value, text.selectionStart) : null;
      if (!found) return close();
    }
    list = rank(all, found.q);
    at = Math.min(at, Math.max(0, list.length - 1));
    draw();
  }

  function choose(x) {
    if (!found) return;
    const label = x.label;
    const tail = text.value.slice(text.selectionStart);
    text.value = `${text.value.slice(0, found.from)}@${label}${/^\s/.test(tail) ? '' : ' '}${tail}`;
    const caret = found.from + label.length + 2;
    text.setSelectionRange(caret, caret);
    const ref = { kind: x.kind, label, id: x.id, ...(x.file ? { file: x.file } : {}) };
    if (x.kind === 'element') {
      ref.item = x.item;
      // The element's anchor comes from its screen: the same record a comment on it would keep.
      kept.pending.push(
        frames.pickNode(x.item, { i: x.i }).then((r) => {
          if (r?.anchor) ref.anchor = { ...r.anchor };
          ref.id = r?.anchor?.selector || '';
        }),
      );
    }
    kept.refs = kept.refs.filter((r) => r.label !== label).concat(ref);
    close();
    text.dispatchEvent(new Event('input'));
  }

  text.addEventListener('keydown', (e) => {
    if (!pop || !found) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!list.length) return;
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      draw();
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.metaKey && !e.ctrlKey && (list.length || !all)) {
      if (list.length) choose(list[at]);
      // Enter before the list has loaded takes the best match once it has.
      else
        prefetch().then(() => {
          found = typing(text.value, text.selectionStart);
          const best = found && rank(all, found.q)[0];
          if (best) choose(best);
        });
    }
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  text.addEventListener('input', update);
  // The list is ready by the time @ is typed: screens' layers take a moment to read.
  text.addEventListener('focus', () => setTimeout(prefetch, 50), { once: true });
  text.addEventListener('click', update);
  text.addEventListener('blur', () => setTimeout(() => document.activeElement !== text && close(), 100));
  text.setAttribute('aria-autocomplete', 'list');

  return {
    /** The mentions still written in `body`. */
    async refs(body) {
      await Promise.all(kept.pending);
      return kept.refs.filter((r) => body.includes(`@${r.label}`));
    },
    reset() {
      kept.refs = [];
      kept.pending = [];
      all = loading = null;
      close();
    },
    close,
  };
}
