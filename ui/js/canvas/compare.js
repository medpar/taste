import { api, load } from '../api.js';
import { attempt, h, toast } from '../dom.js';
import { record } from '../history.js';
import { icon } from '../icons.js';
import { S, emit, item, on, select } from '../store.js';
import { fit } from './camera.js';
import { CLOUD } from '../cloud.js';
import { stageEl } from './stage.js';

/**
 * Before and after: a screen next to, or over, one of its earlier versions.
 * Side by side puts the version to its left; swipe lays it over the screen
 * with a divider to drag; flip shows one or the other. Restore puts the
 * version back, and ⌘Z undoes that.
 */

const GAP = 64;
const MODES = [
  ['side', 'Side by side', 'S'],
  ['swipe', 'Swipe', 'W'],
  ['flip', 'Flip', 'F'],
];
let st = null; // {id, versions, i, mode, split, before}

export const comparing = () => st?.id || null;

function label(x) {
  if (x.v === 'head') return `Last commit${x.at ? `, ${day(x.at)}` : ''}`;
  return `${day(x.at)} ${new Date(x.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function day(iso) {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

/**
 * Opens the comparison for a screen. `since` picks the version the screen had
 * at that time (the one before the next edit), for a comment's before and after;
 * `v` names one.
 */
export async function openCompare(id, { since, v } = {}) {
  const it = item(id);
  if (!it || (it.kind !== 'html' && it.kind !== 'jsx')) return toast('Only drafts keep versions. A live screen follows your app.');
  const r = await attempt(() => api('GET', `/api/versions?item=${encodeURIComponent(id)}`));
  if (!r) return;
  if (!r.versions.length) return toast(`No earlier versions of ${it.title} yet. Taste keeps one each time a screen changes while the canvas is open.`);
  let i = Math.max(0, r.versions.findIndex((x) => x.v === v));
  if (since) {
    const t = Date.parse(since);
    const after = r.versions.map((x, k) => [x, k]).filter(([x]) => x.v !== 'head' && Date.parse(x.at) >= t);
    if (after.length) i = after.at(-1)[1];
  }
  closeCompare();
  st = { id, versions: r.versions, i, mode: st?.mode || 'side', split: 50, before: true };
  select([id]);
  render(true);
  emit('compare');
}

export function closeCompare() {
  if (!st) return false;
  st = null;
  document.querySelector('.compare-ghost')?.remove();
  document.querySelector('.compare-bar')?.remove();
  stageEl().classList.remove('is-comparing');
  emit('compare');
  return true;
}

const version = () => st.versions[st.i];

function setVersion(i) {
  st.i = Math.max(0, Math.min(st.versions.length - 1, i));
  render();
}

function setMode(mode) {
  st.mode = mode;
  st.before = true;
  render(true);
}

/** Keys while comparing. Returns true when the key was used. */
export function compareKey(e) {
  if (!st || e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Escape') closeCompare();
  else if (k === 'ArrowLeft') setVersion(st.i + 1);
  else if (k === 'ArrowRight') setVersion(st.i - 1);
  else if (k === 's' && !e.shiftKey) setMode('side');
  else if (k === 'w') setMode('swipe');
  else if (k === 'f' && st.mode === 'flip') flip();
  else if (k === 'f') setMode('flip');
  else return false;
  return true;
}

function flip() {
  st.before = !st.before;
  render();
}

async function restore() {
  const { id } = st;
  const x = version();
  const r = await attempt(() => api('POST', '/api/versions/restore', { item: id, v: x.v }));
  if (!r) return;
  const back = (v) => api('POST', '/api/versions/restore', { item: id, v }).then(() => load());
  record({ label: 'restore', undo: () => back(r.kept), redo: () => back(x.v) });
  closeCompare();
  toast(`Restored the version from ${label(x)}. ⌘Z undoes it.`);
}

function ghostFor(it) {
  let g = document.querySelector('.compare-ghost');
  if (!g) {
    g = h('div.compare-ghost', {}, h('div.item-label', {}, h('b'), h('span')), h('div.compare-body'));
    document.querySelector('.world').append(g);
  }
  return g;
}

function place(g, it) {
  const side = st.mode === 'side';
  Object.assign(g.style, { left: `${side ? it.x - it.w - GAP : it.x}px`, top: `${it.y}px`, width: `${it.w}px`, height: `${it.h}px`, zIndex: (it.z || 0) + 1 });
  g.style.setProperty('--w', it.w);
  g.style.setProperty('--split', `${st.split}%`);
}

function render(refit = false) {
  const it = item(st.id);
  if (!it) return closeCompare();
  const x = version();
  const g = ghostFor(it);
  place(g, it);
  g.dataset.mode = st.mode;
  g.classList.toggle('is-hidden', st.mode === 'flip' && !st.before);
  g.querySelector('.item-label b').textContent = st.mode === 'side' ? 'Before' : '';
  g.querySelector('.item-label span').textContent = st.mode === 'side' ? label(x) : '';
  const src = `${CLOUD ? `${CLOUD.link}frame/${encodeURI(it.id)}` : it.src}?v=${encodeURIComponent(x.v)}`;
  const body = g.querySelector('.compare-body');
  if (body.dataset.src !== src) {
    body.dataset.src = src;
    const f = h('iframe', { src, name: `compare:${it.id}`, title: `${it.title}, ${label(x)}`, tabIndex: -1 });
    f.addEventListener('load', () => {
      if (S.theme) f.contentWindow?.postMessage({ taste: 1, t: 'theme', scope: S.theme }, '*');
      f.classList.add('is-ready');
      body.querySelectorAll('iframe:not(:last-child)').forEach((old) => old.remove());
    });
    body.append(f);
  }
  g.querySelector('.compare-split')?.remove();
  if (st.mode === 'swipe') g.append(splitter(g));
  stageEl().classList.add('is-comparing');
  bar(it);
  if (refit) {
    const r = st.mode === 'side' ? { x: it.x - it.w - GAP, y: it.y, w: it.w * 2 + GAP, h: it.h } : { x: it.x, y: it.y, w: it.w, h: it.h };
    fit({ x: r.x, y: r.y - 24, w: r.w, h: r.h + 24 }, { pad: 96 });
  }
}

/** The divider of the swipe: drag it to show more of either version. */
function splitter(g) {
  const grip = h('div.compare-split', { role: 'slider', 'aria-label': 'Divider between before and now', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(st.split), tabIndex: 0 }, h('span', {}, 'Before'), h('span', {}, 'Now'));
  grip.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const r = g.getBoundingClientRect();
      st.split = Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100));
      g.style.setProperty('--split', `${st.split}%`);
      grip.setAttribute('aria-valuenow', Math.round(st.split));
    };
    move(e);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', () => grip.removeEventListener('pointermove', move), { once: true });
  });
  grip.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0;
    if (!d) return;
    e.stopPropagation();
    e.preventDefault();
    st.split = Math.max(0, Math.min(100, st.split + d));
    g.style.setProperty('--split', `${st.split}%`);
  });
  return grip;
}

function bar(it) {
  document.querySelector('.compare-bar')?.remove();
  const n = st.versions.length;
  const pick = h(
    'select.compare-pick',
    { 'aria-label': 'Version', onchange: (e) => setVersion(Number(e.target.value)) },
    st.versions.map((x, k) => h('option', { value: k, selected: k === st.i }, label(x))),
  );
  const el = h(
    'div.compare-bar',
    { role: 'toolbar', 'aria-label': `Versions of ${it.title}` },
    h('span.compare-title', {}, h('b', {}, it.title), h('span', {}, `${n} earlier version${n > 1 ? 's' : ''}`)),
    h('div.compare-nav', {}, h('button.icon-btn', { title: 'Older  ←', 'aria-label': 'Older version', disabled: st.i >= n - 1, onclick: () => setVersion(st.i + 1) }, icon('prev')), pick, h('button.icon-btn', { title: 'Newer  →', 'aria-label': 'Newer version', disabled: st.i <= 0, onclick: () => setVersion(st.i - 1) }, icon('next'))),
    h('div.seg', {}, MODES.map(([m, name, key]) => h('button', { 'aria-pressed': String(st.mode === m), title: `${name}  ${key}`, onclick: () => (m === 'flip' && st.mode === 'flip' ? flip() : setMode(m)) }, name))),
    st.mode === 'flip' ? h('button.btn.compare-flip', { onclick: flip, title: 'Show the other one  F' }, st.before ? 'Showing before' : 'Showing now') : null,
    h('span.compare-sep'),
    h('button.btn', { onclick: restore, title: 'Put this version back. ⌘Z undoes it.' }, 'Restore'),
    h('button.btn.btn-solid', { onclick: closeCompare, title: 'Esc' }, 'Done'),
  );
  stageEl().append(el);
}

export function initCompare() {
  on('state', () => st && (item(st.id) ? render() : closeCompare()));
  on('page', closeCompare);
}
