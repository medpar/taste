import { api } from '../api.js';
import { openAsk } from '../agent/ask.js';
import { canAsk } from '../agent/tasks.js';
import { attempt, h, toast } from '../dom.js';
import { S, isFrame, item, items, setTool } from '../store.js';
import { bounds, cam, stageBox, toWorld, viewRect } from './camera.js';
import { NOTE_COLORS } from './items.js';
import { toolDown, track } from './pointer.js';
import { stageEl } from './stage.js';

/**
 * Pictures of the canvas: an area drawn with ⇧C, several screens together,
 * what is in view, or the whole page. Each screen is rendered again at twice
 * its size, so the picture is sharp however far out the canvas is.
 */

const SCALE = 2;
const LARGEST = 8192; // px a side; past that a browser may give up on the canvas
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const load = async (url) => createImageBitmap(await (await fetch(url)).blob());

/** What an item looks like, as a function that draws it on the picture. */
async function drawing(it, scale) {
  if (isFrame(it)) {
    const shot = await api('POST', '/api/shot', { id: it.id, scale });
    const img = await load(shot.url);
    return (g) => (g.drawImage(img, it.x, it.y, img.width / scale, img.height / scale), img.close());
  }
  if (it.kind === 'image') {
    const img = await load(it.src);
    const k = Math.min(it.w / img.width, it.h / img.height);
    return (g) => (g.drawImage(img, it.x + (it.w - img.width * k) / 2, it.y + (it.h - img.height * k) / 2, img.width * k, img.height * k), img.close());
  }
  return (g) => drawNote(g, it);
}

function drawNote(g, it) {
  g.fillStyle = NOTE_COLORS[it.color] || NOTE_COLORS.yellow;
  g.fillRect(it.x, it.y, it.w, it.h);
  g.fillStyle = '#2a281d';
  g.font = `15px ${FONT}`;
  g.textBaseline = 'middle';
  let y = it.y + 14 + 10.5;
  const width = it.w - 32;
  for (const para of (it.text || '').split('\n')) {
    let line = '';
    for (const word of para.split(/(?<=\s)/)) {
      if (line && g.measureText((line + word).trimEnd()).width > width) (g.fillText(line, it.x + 16, y), (y += 21), (line = ''));
      line += word;
    }
    g.fillText(line, it.x + 16, y);
    y += 21;
  }
}

/** A PNG of a stretch of the canvas, `{x, y, w, h}` in canvas units, with everything on it or only `list`. */
export async function picture(rect, list = items()) {
  const scale = Math.min(SCALE, LARGEST / rect.w, LARGEST / rect.h);
  const there = list.filter((it) => hits(rect, it)).sort((a, b) => (a.z || 0) - (b.z || 0));
  const draws = await Promise.all(there.map((it) => drawing(it, scale)));
  const canvas = h('canvas', { width: Math.max(1, Math.round(rect.w * scale)), height: Math.max(1, Math.round(rect.h * scale)) });
  const g = canvas.getContext('2d');
  // An area of one screen is that screen alone; anything wider stands on the canvas's own colour.
  g.fillStyle = getComputedStyle(stageEl()).backgroundColor;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.scale(scale, scale);
  g.translate(-rect.x, -rect.y);
  for (const draw of draws) draw(g);
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  canvas.width = canvas.height = 0; // gives its memory back now
  if (!blob) throw new Error('That area is too large for one picture.');
  return blob;
}

/** Saves a picture in ~/Downloads/Taste, where exports go. */
export async function savePicture(blob, name) {
  const r = await fetch(`/api/capture?${new URLSearchParams({ name })}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: blob });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'The picture was not saved.');
  toast(h('div', {}, 'Saved to ~/Downloads/Taste. ', h('button.toast-link', { onclick: () => api('POST', '/api/reveal', { file: data.file }) }, 'Show')));
}

/** Copies a picture and offers what usually comes next. `make` returns the PNG, later. */
async function deliver(make, name, what) {
  const blob = make();
  blob.catch(() => {});
  const done = await attempt(async () => {
    // The clipboard write has to start inside the click or key press; the picture arrives when it is ready.
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    } catch (e) {
      await blob;
      return 'made'; // the picture is there, the clipboard is not (no focus, or not allowed)
    }
  });
  if (!done) return;
  const png = await blob;
  const link = (label, run) => h('button.toast-link', { onclick: () => attempt(run) }, label);
  toast(
    h(
      'div.toast-row',
      {},
      done === 'copied' ? `Copied ${what}.` : 'The clipboard did not take it.',
      link('Save', () => savePicture(png, name)),
      canAsk() ? link('Ask your agent', async () => openAsk(undefined, { files: [new File([png], `${name}.png`, { type: 'image/png' })] })) : null,
    ),
  );
}

const pad = (b, n) => ({ x: b.x - n, y: b.y - n, w: b.w + 2 * n, h: b.h + 2 * n });

/** Several items on one picture, as they stand on the canvas. */
export function captureItems(ids) {
  const list = ids.map(item).filter(Boolean);
  if (!list.length) return;
  toast('Taking the picture');
  return deliver(() => picture(pad(bounds(list), 48), list), 'Screens', `${list.length} items as one picture`);
}

export const captureView = () => deliver(() => picture(viewRect()), 'View', 'the view');

export function capturePage() {
  if (!items().length) return;
  toast('Taking the picture');
  return deliver(() => picture(pad(bounds(items()), 64)), S.pages.find((p) => p.slug === S.page)?.title || 'Page', 'the page');
}

/** ⇧C: drag over anything on the canvas. */
export function initCapture() {
  toolDown.capture = (e) => {
    const from = toWorld(e.clientX, e.clientY);
    const r0 = stageBox();
    let box = null;
    track(e, {
      move(ev) {
        const to = toWorld(ev.clientX, ev.clientY);
        if (!box && Math.hypot(to.x - from.x, to.y - from.y) * cam.z < 4) return;
        if (!box) stageEl().append((box = h('div.marquee.is-frame.is-capture')));
        box.style.transform = `translate3d(${Math.min(e.clientX, ev.clientX) - r0.left}px, ${Math.min(e.clientY, ev.clientY) - r0.top}px, 0)`;
        box.style.width = `${Math.abs(ev.clientX - e.clientX)}px`;
        box.style.height = `${Math.abs(ev.clientY - e.clientY)}px`;
        box.dataset.size = `${Math.round(Math.abs(to.x - from.x))} × ${Math.round(Math.abs(to.y - from.y))}`;
      },
      up(ev) {
        const to = toWorld(ev.clientX, ev.clientY);
        box?.remove();
        setTool('select');
        if (!box) return toast('Drag over the area to capture.');
        const rect = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
        deliver(() => picture(rect), 'Area', 'the area');
      },
    });
  };
}
