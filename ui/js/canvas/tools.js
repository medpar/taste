import { api, load, upload } from '../api.js';
import { attempt, h, isTyping, toast } from '../dom.js';
import { record } from '../history.js';
import { S, describe, isFrame, item, on, select, setPanel, setTool } from '../store.js';
import { newScreen, recordCreated } from './actions.js';
import { cam, stageBox, toWorld } from './camera.js';
import { pasteText } from './commands.js';
import * as frames from './frames.js';
import { toolDown, track } from './pointer.js';
import { keepLive, setHover, stageEl } from './stage.js';
import { center, editNote, setHint } from './view.js';
import { sendComments } from '../agent/send-to.js';
import { autoSend } from '../panels/handoff.js';
import { stopReview } from '../panels/review.js';
import { composer as wireComposer } from '../compose/index.js';

/** The tools that add things: comments on elements, sticky notes, pasted and dropped reference images. */

let composer = null;
let pending = 0;

export function initTools() {
  const stage = stageEl();

  on('tool', () => {
    closeComposer();
    if (S.tool === 'comment') setHint('Click what you want changed. ', h('b', {}, 'Esc'), ' when you are done.');
    else if (S.tool === 'note') setHint('Click where the note goes.');
    else if (S.tool === 'rect' || S.tool === 'ellipse' || S.tool === 'line') setHint('Drag inside a draft screen to draw. It goes into the element under the pointer. ', h('b', {}, '⇧'), S.tool === 'line' ? ' keeps it straight.' : ' keeps it square.');
    else if (S.tool === 'zoom') setHint('Click to zoom in, ', h('b', {}, '⌥'), '-click to zoom out, or drag over an area.');
    else if (S.tool === 'capture') setHint('Drag over the area to capture. It is copied as a picture.');
    else if (S.tool === 'text') setHint('Click inside a draft screen to add text there.');
    else if (S.tool === 'frame') setHint('Click for a ', h('b', {}, `${S.project?.viewport.width || 1440} wide`), ' screen, or drag to draw one.');
    else setHint();
  });

  let busy = false;
  let queued = null;
  const probe = () => {
    if (!queued) return;
    const { it, x, y } = queued;
    queued = null;
    busy = true;
    const turn = ++pending;
    frames.hit(it.id, x, y).then((r) => {
      busy = false;
      if (turn === pending && !composer && S.tool === 'comment') setHover(r ? { item: it.id, rect: r.rect } : null);
      if (queued) probe();
    });
  };
  stage.addEventListener('pointermove', (e) => {
    if (S.tool !== 'comment' || composer || e.buttons) return;
    const el = e.target.closest?.('.item');
    const it = el ? item(el.dataset.id) : null;
    if (!it || !isFrame(it)) {
      queued = null;
      pending++;
      return setHover(null);
    }
    keepLive(it.id);
    const p = toWorld(e.clientX, e.clientY);
    queued = { it, x: p.x - it.x, y: p.y - it.y };
    if (!busy) probe();
  });
  stage.addEventListener('pointerleave', () => !composer && setHover(null));

  toolDown.comment = (e, it) => {
    if (composer) return closeComposer();
    // An open thread folds back into its pin, so it does not cover the next comment.
    if (S.comment) S.review ? stopReview() : select(S.sel);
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

  // The frame tool: a click drops a screen of the project's size, a drag draws one.
  toolDown.frame = (e) => {
    const a = toWorld(e.clientX, e.clientY);
    const r0 = stageBox();
    let box = null;
    track(e, {
      move(ev) {
        const b = toWorld(ev.clientX, ev.clientY);
        if (!box && Math.hypot(b.x - a.x, b.y - a.y) * cam.z < 6) return;
        if (!box) stage.append((box = h('div.marquee.is-frame')));
        box.style.transform = `translate3d(${Math.min(e.clientX, ev.clientX) - r0.left}px, ${Math.min(e.clientY, ev.clientY) - r0.top}px, 0)`;
        box.style.width = `${Math.abs(ev.clientX - e.clientX)}px`;
        box.style.height = `${Math.abs(ev.clientY - e.clientY)}px`;
        box.dataset.size = `${Math.round(Math.abs(b.x - a.x))} × ${Math.round(Math.abs(b.y - a.y))}`;
      },
      up(ev) {
        const b = toWorld(ev.clientX, ev.clientY);
        box?.remove();
        setTool('select');
        newScreen(box ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) } : { x: a.x, y: a.y });
      },
    });
  };

  addEventListener('paste', (e) => {
    if (isTyping()) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      return addImages(files, center(), true);
    }
    const text = e.clipboardData?.getData('text/plain');
    if (text?.trim()) {
      e.preventDefault();
      pasteText(text);
    }
  });
  // Nothing on the stage is dragged as a file or a picture: moving is the canvas's own.
  stage.addEventListener('dragstart', (e) => e.preventDefault());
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
  composer._close?.();
  composer.remove();
  composer = null;
  setHover(null);
  return true;
}

function openComposer(e, it, target) {
  const stage = stageEl();
  const box = stage.getBoundingClientRect();
  const text = h('textarea.textarea', { rows: 3, placeholder: 'What should change? @ to mention', 'aria-label': 'Comment' });
  const label = h('div.composer-target', {}, it.title);
  const cx = wireComposer(text, { screen: () => it.id });
  const mine = (composer = h('div.composer', {}, label, text, cx.tray));
  cx.listen(mine);
  mine._close = cx.close;
  let sending = false;
  const send = async () => {
    if (sending) return;
    if (!text.value.trim() && !cx.hasFiles) return text.focus();
    sending = true;
    const extra = await cx.value().finally(() => (sending = false));
    if (!extra.body && !extra.files) return text.focus();
    await target.ready;
    const post = () => api('POST', '/api/comments', { item: it.id, anchor: target.anchor, ...extra });
    const c = await attempt(post);
    if (!c) return;
    record({ label: 'comment', undo: () => api('DELETE', '/api/comments', { ids: [c.id] }), redo: post });
    if (composer === mine) closeComposer();
    if (autoSend()) sendComments([c.id]);
    await load().catch(() => {});
    // Enter adds the comment and closes the composer; it does not open the comment's thread.
    select([it.id]);
    S.filter = 'open';
    setPanel('comments', { reveal: false });
  };
  text.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      send();
    } else if (ev.key === 'Escape') closeComposer();
  });
  mine.append(h('div.composer-foot', {}, h('span', {}, 'Enter to add'), h('div.composer-act', {}, cx.button(), h('button.btn.btn-solid', { onclick: send }, 'Add comment'))));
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

export async function addNote(x, y, text = '') {
  const r = await attempt(() => api('POST', '/api/items', { kind: 'note', page: S.page, text, box: { x: Math.round(x), y: Math.round(y), w: 260, h: text.length > 160 ? 280 : 200 } }));
  setTool('select');
  if (!r) return;
  recordCreated([r.id], 'note');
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
export async function addImages(files, at, centred) {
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
  recordCreated(ids, ids.length === 1 ? 'reference' : `${ids.length} references`);
  toast(ids.length === 1 ? 'Reference added' : `${ids.length} references added`);
}
