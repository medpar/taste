import { openAsk } from './agent/ask.js';
import { canAsk } from './agent/tasks.js';
import { api } from './api.js';
import { commands } from './commands.js';
import { h } from './dom.js';
import { icon } from './icons.js';
import { S, allItems, item, isFrame, select, setPage } from './store.js';
import { reveal } from './canvas/view.js';

/**
 * Quick actions, ⌘K: every command, screen, page and recipe by name. What it
 * cannot find it hands to your agent, with what is picked.
 */

const RECENT = 'taste.recent';
let open = null;
let recipes = [];

const recent = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT)) || [];
  } catch {
    return [];
  }
};
const remember = (key) => {
  try {
    localStorage.setItem(RECENT, JSON.stringify([key, ...recent().filter((k) => k !== key)].slice(0, 6)));
  } catch {}
};

/** How well `q` fits a name: its letters in order, better at the start of words and next to each other. 0 is no match. */
export function score(q, text) {
  const s = text.toLowerCase();
  const at = s.indexOf(q);
  if (at >= 0) return 100 - Math.min(40, at) + (at === 0 || /\W/.test(s[at - 1]) ? 40 : 0) - s.length * 0.1;
  let i = 0;
  let points = 0;
  let last = -2;
  for (const c of q) {
    if (c === ' ') continue;
    const k = s.indexOf(c, i);
    if (k < 0) return 0;
    points += k === last + 1 ? 4 : k === 0 || /\W/.test(s[k - 1]) ? 5 : 0.5;
    last = k;
    i = k + 1;
  }
  return points >= q.length * 2 ? points : 0;
}

function everything() {
  const out = commands().filter((c) => !c.when || c.when()).map((c) => ({ ...c, kind: c.group || '', icon: c.icon }));
  for (const p of S.pages) out.push({ label: p.title, kind: 'Page', icon: 'page', key: `page:${p.slug}`, run: () => setPage(p.slug) });
  for (const it of allItems()) if (isFrame(it) || it.kind === 'image') out.push({ label: it.title, kind: S.pages.find((p) => p.slug === it.page)?.title || 'Screen', icon: 'frame', key: `item:${it.id}`, run: () => go(it.id) });
  if (canAsk()) for (const r of recipes) out.push({ label: r.title, kind: 'Ask', icon: 'agent', key: `recipe:${r.id}`, run: () => openAsk(r.prompt) });
  return out.map((x) => ({ ...x, key: x.key || `cmd:${x.label}` }));
}

function go(id) {
  const it = item(id);
  if (!it) return;
  if (it.page !== S.page) setPage(it.page);
  select([id]);
  requestAnimationFrame(() => reveal([id], { force: true }));
}

export function closePalette() {
  if (!open) return false;
  open.remove();
  open = null;
  return true;
}

export function openPalette() {
  if (closePalette()) return;
  const back = document.activeElement;
  let list = [];
  let at = 0;
  const input = h('input.pal-input', { placeholder: canAsk() ? 'Find a command or a screen, or say what you want' : 'Find a command or a screen', 'aria-label': 'Quick actions', spellcheck: false, autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'pal-list' });
  const box = h('div.pal-list', { id: 'pal-list', role: 'listbox' });
  const el = (open = h('div.pal-scrim', { onpointerdown: (e) => e.target === el && close() }, h('div.pal', { role: 'dialog', 'aria-label': 'Quick actions' }, input, box)));

  const close = () => {
    closePalette();
    back?.isConnected && back.focus?.({ preventScroll: true });
  };
  const run = (x) => {
    close();
    if (!x) return;
    if (x.key) remember(x.key);
    x.run();
  };

  const all = everything();
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    if (q) {
      const found = all.map((x) => [score(q, x.label) || (`${x.words || ''} ${x.kind}`.toLowerCase().includes(q) ? 20 : 0), x]).filter(([n]) => n > 0);
      list = found.sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, x]) => x);
      if (canAsk()) list.push({ label: `Ask your agent: “${input.value.trim()}”`, kind: '', icon: 'agent', run: () => openAsk(input.value.trim()) });
    } else {
      const keys = recent();
      const first = keys.map((k) => all.find((x) => x.key === k)).filter(Boolean);
      list = [...first, ...all.filter((x) => !keys.includes(x.key))].slice(0, 60);
    }
    at = Math.min(at, Math.max(0, list.length - 1));
    box.replaceChildren(
      ...(list.length
        ? list.map((x, i) => {
            const row = h('div.pal-row', { role: 'option', id: `pal-${i}`, onclick: () => run(x), onpointermove: () => at !== i && mark(i) }, icon(x.icon || 'chevron', 14), h('span.pal-label', {}, x.label), h('span.pal-kind', {}, x.kind), x.kbd ? h('kbd', {}, x.kbd) : null);
            return row;
          })
        : [h('div.pal-none', {}, 'Nothing by that name.')]),
    );
    mark(at);
  };
  const mark = (i, scroll) => {
    box.children[at]?.setAttribute('aria-selected', 'false');
    at = i;
    const row = box.children[at];
    if (!row || !list.length) return;
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    if (scroll) row.scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('input', () => ((at = 0), draw(), (box.scrollTop = 0)));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const n = list.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') (e.preventDefault(), n && mark((at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n, true));
    else if (e.key === 'Enter' && !e.isComposing) (e.preventDefault(), run(list[at]));
    else if (e.key === 'Escape' || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) (e.preventDefault(), close());
    else if (e.key === 'Tab') e.preventDefault();
  });
  document.body.append(el);
  draw();
  input.focus();
  if (canAsk() && !recipes.length)
    api('GET', '/api/agents')
      .then((r) => ((recipes = r.recipes), open === el && (all.splice(0, all.length, ...everything()), draw())))
      .catch(() => {});
}
