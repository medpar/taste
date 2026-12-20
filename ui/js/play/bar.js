import { h, isTyping, menu, toast } from '../dom.js';
import { icon } from '../icons.js';
import { P, here, on, screen, siblings } from './state.js';
import { SIZES } from './viewport.js';

/**
 * The player's bar, laid out as a browser's: Back, Forward and Reload, the
 * screen's place as an address that opens a list of every screen, then the
 * window's size, its scale, the hotspots, the errors the screen reported, and
 * the ways out. Keys follow Figma's prototype view where they can.
 */

let A = {}; // the player's actions
let bar;
let sizeBtn = null;
let zoomBtn = null;
let lastSizeKey = '';
let lastZoomText = '';

const btn = (name, label, kbd, onclick, opts = {}) => h('button.pl-btn', { title: kbd ? `${label}  ${kbd}` : label, 'aria-label': label, onclick, ...opts }, icon(name, 15));

function render() {
  const e = here();
  const s = screen(e?.id);
  const list = siblings();
  const i = list.findIndex((x) => x.id === s?.id);
  const size = SIZES.find((x) => x.key === P.size);
  const dead = P.dead.length;
  bar.replaceChildren(
    h(
      'div.pl-start',
      {},
      P.embed ? btn('close', 'Close the preview', 'Esc', A.close) : h('a.pl-btn', { href: './', title: 'Open the canvas', 'aria-label': 'Open the canvas' }, icon('home', 15)),
      h('span.pl-sep'),
      btn('arrow-left', 'Back', '⌘[', A.back, { disabled: P.at <= 0 }),
      btn('arrow-right', 'Forward', '⌘]', A.forward, { disabled: P.at >= P.hist.length - 1 }),
      btn('rotate', 'Reload', '⌘R', A.reload, { disabled: !e }),
    ),
    h(
      'div.pl-address',
      {},
      btn('prev', 'Previous screen', '←', () => A.step(-1), { disabled: list.length < 2, class: 'pl-step' }),
      h(
        'button.pl-where',
        { title: 'Go to any screen', 'aria-haspopup': 'listbox', onclick: switcher },
        s ? [h('span.pl-page', {}, s.pageTitle), h('span.pl-slash', {}, '/'), h('b', {}, s.title), list.length > 1 && i >= 0 ? h('span.pl-count', {}, `${i + 1} of ${list.length}`) : null] : 'Loading',
        icon('down', 12),
      ),
      btn('next', 'Next screen', '→', () => A.step(1), { disabled: list.length < 2, class: 'pl-step' }),
    ),
    h(
      'div.pl-end',
      {},
      (sizeBtn = h('button.pl-btn.pl-text', { title: 'Window size  1–5', 'aria-haspopup': 'menu', onclick: sizeMenu }, icon(size?.icon || 'frame', 15), h('span', {}, size?.label || 'Custom'))),
      (zoomBtn = h('button.pl-btn.pl-text', { title: P.zoom === 'fit' ? 'Shown to fit. Show at 100%  Z' : 'Shown at its size. Fit the window  Z', onclick: () => A.zoomTo(P.zoom === 'fit' ? 1 : 'fit') }, P.zoom === 'fit' ? 'Fit' : `${Math.round(P.zoom * 100)}%`)),
      h(
        'button.pl-btn.pl-text',
        {
          'aria-pressed': String(P.hints),
          title: `${P.hints ? 'Hide' : 'Show'} what can be clicked  H${dead ? `\n${dead} lead nowhere: ${P.dead.slice(0, 6).join(', ')}${dead > 6 ? '…' : ''}` : ''}`,
          onclick: () => A.setHints(!P.hints),
        },
        icon('pointer', 15),
        dead ? h('span.pl-badge.is-warn', {}, String(dead)) : null,
      ),
      P.errors.length ? h('button.pl-btn.pl-text.is-error', { title: 'Errors in this screen', onclick: errors }, icon('bug', 15), h('span.pl-badge.is-bad', {}, String(P.errors.length))) : null,
      h('span.pl-sep'),
      P.embed ? btn('external', 'Open in a browser tab', '', () => window.open(location.href.replace(/([?&])embed=1&?/, '$1').replace(/[?&]$/, ''), '_blank')) : null,
      document.fullscreenEnabled ? btn('expand', 'Full screen', 'F', fullscreen) : null,
    ),
  );
}

function sizeMenu(e) {
  const own = screen(here()?.id);
  const tick = (k) => (P.size === k ? '✓  ' : '    ');
  menu(e.currentTarget, [
    { label: `${tick('screen')}Screen  ${own?.w || ''}`, kbd: '1', run: () => A.setSize('screen') },
    ...SIZES.slice(1).map((x, n) => ({ label: `${tick(x.key)}${x.label}  ${x.w}${x.h ? ` × ${x.h}` : ''}`, kbd: String(n + 2), run: () => A.setSize(x.key) })),
    '-',
    { label: 'Turn sideways', disabled: !P.shown?.device, run: () => A.setSize('custom', P.shown.h, P.shown.w) },
    P.size === 'custom' ? { label: `${tick('custom')}Custom  ${P.shown?.w} × ${P.shown?.h}`, run: () => {} } : null,
  ]);
}

/** Every screen of the project, by page, to jump to; type to narrow it. */
function switcher(e) {
  document.querySelector('.pl-pop')?.remove();
  const anchor = e.currentTarget.getBoundingClientRect();
  const field = h('input.pl-find', { placeholder: 'Find a screen', 'aria-label': 'Find a screen', spellcheck: false });
  const list = h('div.pl-list', { role: 'listbox' });
  const pop = h('div.pl-pop', { style: `left:${Math.max(8, anchor.left + anchor.width / 2 - 170)}px;top:${anchor.bottom + 6}px` }, field, list);
  const fill = () => {
    const words = field.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = P.screens.filter((s) => words.every((w) => `${s.pageTitle} ${s.title} ${s.id}`.toLowerCase().includes(w)));
    let page = null;
    list.replaceChildren(
      ...hits.flatMap((s) => [
        s.page !== page ? h('div.pl-group', {}, (page = s.page) && s.pageTitle) : null,
        h('button.pl-item', { role: 'option', 'aria-selected': String(s.id === here()?.id), onclick: () => (pop.remove(), A.open(s.id)) }, h('span', {}, s.title), s.variant ? h('small', {}, 'variation') : h('small', {}, s.w ? `${s.w}` : '')),
      ]),
    );
    if (!hits.length) list.append(h('div.pl-empty', {}, 'No screen by that name'));
  };
  field.addEventListener('input', fill);
  pop.addEventListener('keydown', (ev) => {
    const all = [...list.querySelectorAll('.pl-item')];
    const at = all.indexOf(document.activeElement);
    if (ev.key === 'Escape') ev.stopPropagation(), pop.remove(), bar.querySelector('.pl-where')?.focus();
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') ev.preventDefault(), all[Math.max(0, Math.min(all.length - 1, at + (ev.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    else if (ev.key === 'Enter' && document.activeElement === field) all[0]?.click();
  });
  document.body.append(pop);
  fill();
  field.focus();
  setTimeout(() => addEventListener('pointerdown', (ev) => !pop.contains(ev.target) && pop.remove(), { once: true, capture: true }));
}

/** What went wrong in the screen: script errors, console errors, files that did not load. */
function errors(e) {
  document.querySelector('.pl-pop')?.remove();
  const r = e.currentTarget.getBoundingClientRect();
  const text = P.errors.map((x) => `${x.message}${x.source ? `\n  ${x.source.split('/').slice(-2).join('/')}${x.line ? `:${x.line}` : ''}` : ''}`).join('\n\n');
  const pop = h(
    'div.pl-pop.pl-errors',
    { style: `right:${Math.max(8, innerWidth - r.right)}px;top:${r.bottom + 6}px` },
    h('div.pl-group', {}, `${P.errors.length} ${P.errors.length === 1 ? 'problem' : 'problems'} in this screen`),
    h('pre', {}, text),
    h('div.pl-row', {}, h('button.btn', { onclick: () => navigator.clipboard.writeText(text).then(() => toast('Copied')) }, 'Copy for your agent')),
  );
  document.body.append(pop);
  setTimeout(() => addEventListener('pointerdown', (ev) => !pop.contains(ev.target) && pop.remove(), { once: true, capture: true }));
}

const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}));

function keys(e) {
  if (isTyping(e.target) || e.defaultPrevented) return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key;
  const act = (fn) => (e.preventDefault(), fn());
  if (k === 'Escape' && !document.querySelector('.pl-pop, .menu')) return act(A.close);
  if ((mod && k === '[') || (e.altKey && k === 'ArrowLeft')) return act(A.back);
  if ((mod && k === ']') || (e.altKey && k === 'ArrowRight')) return act(A.forward);
  if (mod && k.toLowerCase() === 'r') return act(A.reload);
  if (mod && (k === '=' || k === '+')) return act(() => A.zoomTo(Math.min(2, (P.shown?.z || 1) * 1.25)));
  if (mod && k === '-') return act(() => A.zoomTo(Math.max(0.25, (P.shown?.z || 1) * 0.8)));
  if (mod && k === '0') return act(() => A.zoomTo(1));
  if (mod || e.altKey) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') return act(() => A.step(k === 'ArrowLeft' ? -1 : 1));
  if (k === 'r') return act(A.restart);
  if (k === 'h') return act(() => A.setHints(!P.hints));
  if (k === 'z') return act(() => A.zoomTo(P.zoom === 'fit' ? 1 : 'fit'));
  if (k === 'f' && document.fullscreenEnabled) return act(fullscreen);
  if (k === 'l') return act((ev) => bar.querySelector('.pl-where')?.click());
  if (/^[1-5]$/.test(k)) return act(() => A.setSize(SIZES[+k - 1].key));
}

export function mountBar(root, actions) {
  A = actions;
  bar = h('header.pl-bar', { role: 'toolbar', 'aria-label': 'Preview' });
  root.append(bar);
  on('nav state hints links errors working', render);
  on('size', () => {
    const zText = P.zoom === 'fit' ? 'Fit' : `${Math.round(P.zoom * 100)}%`;
    if (P.size !== lastSizeKey) {
      lastSizeKey = P.size;
      lastZoomText = zText;
      return render();
    }
    if (zoomBtn && zText !== lastZoomText) {
      lastZoomText = zText;
      zoomBtn.textContent = zText;
    }
  });
  addEventListener('keydown', keys);
  render();
}
