import { api, load, upload } from '../api.js';
import { attempt, h, isTyping, toast } from '../dom.js';
import { S, describe, isFrame, item, on, select, setPanel, setTool } from '../store.js';
import { cam, toWorld } from './camera.js';
import * as frames from './frames.js';
import { toolDown } from './pointer.js';
import { keepLive, setHover, stageEl } from './stage.js';
import { center, editNote, setHint } from './view.js';

/** The tools that add things: comments on elements, sticky notes, pasted and dropped reference images. */

let composer = null;
let pending = 0;

export function initTools() {
  const stage = stageEl();

  on('tool', () => {
    closeComposer();
    if (S.tool === 'comment') setHint('Click what you want changed. ', h('b', {}, 'Esc'), ' when you are done.');
    else if (S.tool === 'note') setHint('Click where the note goes.');
    else setHint();
  });

  stage.addEventListener('pointermove', (e) => {
    if (S.tool !== 'comment' || composer || e.buttons) return;
    const el = e.target.closest?.('.item');
    const it = el ? item(el.dataset.id) : null;
    if (!it || !isFrame(it)) return setHover(null);
    keepLive(it.id);
    const p = toWorld(e.clientX, e.clientY);
    const turn = ++pending;
    frames.hit(it.id, p.x - it.x, p.y - it.y).then((r) => {
      if (turn !== pending || composer || S.tool !== 'comment') return;
      setHover(r ? { item: it.id, rect: r.rect } : null);
    });
  });
  stage.addEventListener('pointerleave', () => !composer && setHover(null));

  toolDown.comment = (e, it) => {
    if (composer) return closeComposer();
    if (!it) return;
    pending++;
    const p = toWorld(e.clientX, e.clientY);
    const local = [Math.round(p.x - it.x), Math.round(p.y - it.y)];
    // The composer opens at once; the frame says which element was clicked a moment later.
    const target = { anchor: { point: local } };
    target.ready = (isFrame(it) ? frames.hit(it.id, local[0], local[1]) : Promise.resolve(null)).then((r) => {
      if (r) target.anchor = { ...r.anchor, rect: r.rect };
      return r;
    });
    openComposer(e, it, target);
  };

  toolDown.note = async (e) => {
    const p = toWorld(e.clientX, e.clientY);
    await addNote(p.x, p.y);
  };

  addEventListener('paste', (e) => {
    if (isTyping()) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      return addImages(files, center(), true);
    }
    const text = e.clipboardData?.getData('text/plain')?.trim();
    if (text) {
      e.preventDefault();
      const c = center();
      addNote(c.x - 130, c.y - 100, text);
    }
  });
  stage.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault();
  });
  stage.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    addImages(files, toWorld(e.clientX, e.clientY), false);
  });
}

/* ---------- comments ---------- */

export function closeComposer() {
  if (!composer) return false;
  composer.remove();
  composer = null;
  setHover(null);
  return true;
}

function openComposer(e, it, target) {
  const stage = stageEl();
  const box = stage.getBoundingClientRect();
  const text = h('textarea.textarea', { rows: 3, placeholder: 'What should change?', 'aria-label': 'Comment' });
  const label = h('div.composer-target', {}, it.title);
  const mine = (composer = h('div.composer', {}, label, text));
  const send = async () => {
    const body = text.value.trim();
    if (!body) return text.focus();
    await target.ready;
    const c = await attempt(() => api('POST', '/api/comments', { item: it.id, anchor: target.anchor, body }));
    if (!c) return;
    if (composer === mine) closeComposer();
    await load().catch(() => {});
    select([it.id], { comment: c.id });
    S.filter = 'open';
    setPanel('comments');
  };
  text.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      send();
    } else if (ev.key === 'Escape') closeComposer();
  });
  mine.append(h('div.composer-foot', {}, h('span', {}, 'Enter to add'), h('button.btn.btn-solid', { onclick: send }, 'Add comment')));
  stage.append(mine);
  const x = Math.min(e.clientX - box.left + 14, box.width - mine.offsetWidth - 12);
  const y = Math.min(e.clientY - box.top + 14, box.height - mine.offsetHeight - 12);
  mine.style.left = `${Math.max(12, x)}px`;
  mine.style.top = `${Math.max(12, y)}px`;
  // The click that opened the composer would take the focus back; focus after it has settled, too.
  text.focus();
  requestAnimationFrame(() => composer === mine && text.focus());
  target.ready.then((r) => {
    if (composer !== mine || !r) return;
    setHover({ item: it.id, rect: r.rect });
    label.textContent = `${it.title} / ${describe(r.anchor)}`;
  });
}

/* ---------- notes and reference images ---------- */

async function addNote(x, y, text = '') {
  const r = await attempt(() => api('POST', '/api/items', { kind: 'note', page: S.page, text, box: { x: Math.round(x), y: Math.round(y), w: 260, h: text.length > 160 ? 280 : 200 } }));
  setTool('select');
  if (!r) return;
  await load().catch(() => {});
  select([r.id]);
  const it = item(r.id);
  if (it && !text) editNote(it);
}

const sizeOf = (file) =>
  createImageBitmap(file)
    .then((b) => ({ w: b.width, h: b.height }))
    .catch(() => ({ w: 480, h: 360 }));

/** Puts images on the page, in a row from `at`. Pasted images are centred on it. */
async function addImages(files, at, centred) {
  if (!S.page) return;
  const ids = [];
  let x = at.x;
  for (const file of files) {
    const natural = await sizeOf(file);
    // Screenshots are usually retina: show them at a size that reads on the canvas.
    const w = Math.min(natural.w, Math.max(320, Math.min(900, 640 / cam.z)));
    const hgt = Math.round((w * natural.h) / natural.w);
    const r = await attempt(() => upload(file, { page: S.page, x: centred ? x - w / 2 : x, y: centred ? at.y - hgt / 2 : at.y, w, h: hgt }));
    if (r?.id) ids.push(r.id);
    x += w + 40;
  }
  if (!ids.length) return;
  await load().catch(() => {});
  select(ids);
  toast(ids.length === 1 ? 'Reference added' : `${ids.length} references added`);
}
