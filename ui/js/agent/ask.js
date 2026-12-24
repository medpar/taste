import { api } from '../api.js';
import { composer } from '../compose/index.js';
import { stageEl } from '../canvas/stage.js';
import { setHint } from '../canvas/view.js';
import { attempt, copy, h, menu, mount, toast } from '../dom.js';
import { icon } from '../icons.js';
import { S, describe, item, on, page, select, setPanel } from '../store.js';
import { chats } from './at-work.js';
import { chatName } from './send-to.js';
import { agentName, ask, canAsk, prefs, setPrefs } from './tasks.js';
import { saveRecipeDialog } from './recipes.js';

/**
 * The Ask bar: A opens it at the foot of the canvas, about whatever is
 * picked, and it follows the selection while it is open. What you write goes
 * to an agent on this computer, which starts at once.
 */

let bar = null; // {el, text, draw}
let draft = '';
let recipes = [];
let via = null; // the id of the chat to ask, instead of an agent in the background
let runs = 1; // directions to try on one screen, or 'each': one agent per screen

/** What the request is about: the picked elements, the selected items, or the page. */
function about() {
  if (S.elements.length) return S.elements.map((e) => ({ id: e.item, anchor: e.anchor, label: `${item(e.item)?.title || e.item} / ${describe(e.anchor)}` }));
  return S.sel.map(item).filter(Boolean).map((it) => ({ id: it.id, label: it.title }));
}

const isDraft = (id) => ['html', 'jsx'].includes(item(id)?.kind);
const listening = () => !!S.agent?.listening;
/** The chat this request goes to, or null for the background. */
const chat = () => chats().find((c) => c.id === via) || (S.agents.length ? null : chats()[0]) || null;

function chips(list) {
  const shown = list.slice(0, 3);
  if (!list.length) return [h('span.ask-chip', {}, icon('page', 12), h('span', {}, `${page()?.title || 'This page'}, the whole page`))];
  return [
    ...shown.map((x) => h('span.ask-chip', { title: x.label }, icon(x.anchor ? 'target' : 'frame', 12), h('span', {}, x.label))),
    list.length > 3 ? h('span.ask-chip', {}, `and ${list.length - 3} more`) : null,
    h('button.icon-btn.ask-clear', { title: 'Ask about the whole page instead', 'aria-label': 'Ask about the whole page instead', onclick: () => (select([]), bar?.text.focus()) }, icon('close', 12)),
  ];
}

const tick = (on, label) => `${on ? '✓ ' : ''}${label}`;

export function agentMenu(e, redraw, { get = prefs, set = setPrefs, first = [], own = true } = {}) {
  const p = get();
  const rows = [...first];
  const kind = first.length ? 'Background: ' : '';
  for (const a of S.agents) {
    if (rows.length) rows.push('-');
    rows.push({ label: tick(own && p.agent === a.id && !p.model, `${kind}${a.name}`), run: () => (set({ agent: a.id, model: '' }), redraw()) });
    for (const m of a.models) rows.push({ label: tick(own && p.agent === a.id && p.model === m.id, `${kind}${a.name}, ${m.name}`), run: () => (set({ agent: a.id, model: m.id }), redraw()) });
  }
  menu(e.currentTarget, rows);
}

function scopeMenu(e, redraw) {
  const { scope } = prefs();
  menu(e.currentTarget, [
    { label: tick(scope === 'designs', 'Change the designs only'), run: () => (setPrefs({ scope: 'designs' }), redraw()) },
    { label: tick(scope === 'code', 'Change the app’s code too'), run: () => (setPrefs({ scope: 'code' }), redraw()) },
  ]);
}

function runsMenu(e, list, redraw) {
  const set = (v) => () => ((runs = v), redraw());
  menu(
    e.currentTarget,
    list.length > 1
      ? [
          { label: tick(runs !== 'each', 'One agent for all of them'), run: set(1) },
          { label: tick(runs === 'each', 'One agent per screen, at the same time'), run: set('each') },
        ]
      : [1, 2, 3, 4].map((n) => ({ label: tick(runs === n, n === 1 ? 'Change this screen' : `Try ${n} directions, on copies`), run: set(n) })),
  );
}

/** The recipes that fit what is picked; typing / filters them. */
function fitting(list, q) {
  const el = list.some((x) => x.anchor);
  const ok = recipes.filter((r) => r.on === 'any' || (r.on === 'element' ? el : r.on === 'screen' ? list.length && !el : !list.length));
  return q == null ? ok.slice(0, 5) : ok.filter((r) => r.title.toLowerCase().includes(q.toLowerCase()));
}

export function closeAsk() {
  if (!bar) return false;
  const { el, cx } = bar;
  draft = bar.text.value;
  bar = null;
  cx.close();
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 130);
  return true;
}

/** Opens the bar, or gives it the cursor; `prompt` and `files` go into it. */
export function openAsk(prompt, { files = [] } = {}) {
  if (!canAsk()) return toast('Agents run on the owner’s computer. Leave a comment and they will get it.');
  if (bar) {
    if (prompt != null) (bar.text.value = prompt), bar.grow();
    if (files.length) bar.cx.add(files);
    return bar.text.focus();
  }
  setHint();
  const text = h('textarea.ask-text', { rows: 1, placeholder: 'What should your agent do? / for recipes, @ to mention', 'aria-label': 'What your agent should do', spellcheck: true, value: prompt ?? draft });
  const cx = composer(text, { screen: () => S.sel[0] || S.element?.item || null });
  const top = h('div.ask-about');
  const list = h('div.ask-recipes');
  const foot = h('div.ask-foot');
  const el = h('form.composer.ask', { 'aria-label': 'Ask your agent', onsubmit: (e) => (e.preventDefault(), send()) }, top, h('div.ask-main', {}, text), cx.tray, list, foot);
  cx.listen(el);
  const grow = () => {
    text.style.height = 'auto';
    text.style.height = `${Math.min(text.scrollHeight, 180)}px`;
  };

  function draw() {
    const things = about();
    const p = prefs();
    mount(top, chips(things));
    drawRecipes(things);
    const many = new Set(things.map((x) => x.id)).size;
    const one = many === 1 && isDraft(things[0].id);
    if (many < 2 && runs === 'each') runs = 1;
    if (!one && typeof runs === 'number') runs = 1;
    const to = chat();
    const pickWho = (e) => agentMenu(e, draw, { own: !to, set: (v) => ((via = null), setPrefs(v)), first: chats().map((c) => ({ label: tick(to?.id === c.id, `Chat: ${chatName(c)}`), run: () => ((via = c.id), draw()) })) });
    const model = S.agents.find((a) => a.id === p.agent)?.models.find((m) => m.id === p.model)?.name;
    const drop = (label, title, onclick) => h('button.btn.ask-drop', { type: 'button', title, 'aria-haspopup': 'menu', onclick }, label, icon('down', 11));
    mount(
      foot,
      to
        ? [cx.button(), drop(`Chat: ${chatName(to)}`, 'Who gets this: a chat, or a new agent in the background', pickWho)]
        : S.agents.length
        ? [
            cx.button(),
            drop(`${chats().length ? 'Background: ' : ''}${agentName(p.agent)}${model ? `, ${model}` : ''}`, chats().length ? 'Who gets this: a chat, or a new agent in the background' : 'Which agent and model', pickWho),
            drop(p.scope === 'code' ? 'Designs and code' : 'Designs only', 'What it may change', (e) => scopeMenu(e, draw)),
            many > 1 || one ? drop(runs === 'each' ? 'One agent per screen' : many > 1 ? 'One agent' : runs > 1 ? `${runs} directions` : '1 direction', many > 1 ? 'One agent for every screen, or one each' : 'Try several directions side by side', (e) => runsMenu(e, things, draw)) : null,
          ]
        : h('span.ask-none', {}, 'Install Claude Code or Codex on this computer to ask from here.'),
      h('span.ask-gap'),
      S.agents.length || to || listening() ? h('button.btn.btn-solid', { type: 'submit', title: 'Ask  ↵' }, 'Ask', h('kbd', {}, '↵')) : h('button.btn.btn-line', { type: 'button', onclick: copyIt }, 'Copy as a prompt'),
    );
  }

  function drawRecipes(things) {
    const v = text.value;
    const q = /^\/(.*)$/.exec(v)?.[1];
    const rows = v && q == null ? [] : fitting(things, q);
    list.hidden = !rows.length && q == null;
    list.replaceChildren(
      ...rows.map((r, i) => h('button.ask-recipe', { type: 'button', title: r.prompt, class: q != null && !i ? 'is-first' : '', onclick: () => use(r) }, r.title)),
      ...(q != null && !rows.length ? [h('span.ask-none', {}, 'No recipe by that name.')] : []),
    );
  }

  function use(r) {
    text.value = r.prompt;
    if (r.scope === 'code') setPrefs({ scope: 'code' });
    grow();
    draw();
    text.focus();
    text.setSelectionRange(text.value.length, text.value.length);
  }

  /** The request in words, for an agent that is not started from here. */
  async function words() {
    const { body, files = [] } = await cx.value();
    const things = about();
    const at = things.map((x) => `- taste/pages/${x.id}${x.anchor?.line ? `:${x.anchor.line}` : ''}  ${x.label}`);
    return [body, at.length ? `About:\n${at.join('\n')}` : `On the page taste/pages/${S.page}/.`, ...(files.length ? [`With it:\n${files.map((f) => `- taste/${f.path}`).join('\n')}`] : [])].join('\n\n');
  }
  async function copyIt() {
    if (!text.value.trim()) return text.focus();
    copy(`Read taste/AGENTS.md first.\n\n${await words()}`, 'Copied. Paste it into your agent.');
  }

  let sending = false;
  async function send() {
    const first = /^\//.test(text.value) && list.querySelector('.is-first');
    if (first) return first.click();
    if (sending) return;
    if (!text.value.trim()) return text.focus();
    sending = true;
    el.classList.add('is-sending');
    try {
      const to = chat();
      if (to) {
        if (!(await attempt(async () => api('POST', '/api/handoff', { ids: [], note: await words(), ...(to.chosen ? { to: to.id } : {}) })))) return;
        toast(to.waits ? `Went to “${chatName(to)}”` : `Will go to “${chatName(to)}” when it is done with your comments`);
      } else {
        const { body, files, refs } = await cx.value();
        const things = about();
        const tasks = await ask({ prompt: body, files, refs, targets: things.map(({ id, anchor }) => ({ id, anchor })), ...(runs === 'each' ? { each: true } : runs > 1 ? { directions: runs } : {}) });
        if (!tasks) return;
        if (tasks.length > 1) toast(`${tasks.length} agents started`);
      }
      text.value = draft = '';
      runs = 1;
      closeAsk();
      if (!to) setPanel('tasks', { reveal: false });
      stageEl().focus({ preventScroll: true });
    } finally {
      sending = false;
      el.classList.remove('is-sending');
    }
  }

  text.addEventListener('input', () => (grow(), drawRecipes(about())));
  text.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) (e.preventDefault(), send());
    else if (e.key === 'Escape') (closeAsk(), stageEl().focus({ preventScroll: true }));
    else if (e.key.toLowerCase() === 's' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (text.value.trim()) saveRecipeDialog({ prompt: text.value.trim(), on: S.elements.length ? 'element' : S.sel.length ? 'screen' : 'any', scope: prefs().scope }, (r) => (recipes = r));
    }
  });
  bar = { el, text, draw, grow, cx };
  stageEl().append(el);
  if (files.length) cx.add(files);
  draw();
  grow();
  text.focus();
  requestAnimationFrame(() => bar?.text === text && text.focus());
  api('GET', '/api/agents')
    .then((r) => {
      recipes = r.recipes;
      S.agents = r.agents;
      if (bar?.el === el) draw();
    })
    .catch(() => {});
}

export function initAsk() {
  // The bar follows what is picked, and keeps the cursor: pick, type, pick something else, go on typing.
  on('sel page', () => {
    if (!bar) return;
    bar.draw();
    if (!S.editing) requestAnimationFrame(() => bar?.text.focus());
  });
  on('tool', () => S.tool !== 'select' && closeAsk());
}

export const askOpen = () => !!bar;

