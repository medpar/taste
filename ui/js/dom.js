/** Tiny DOM helpers. `h('div.row', {onclick}, 'text', child)` builds an element. */

function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
}

export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'draggable') el.draggable = !!v;
    else if (v == null || v === false) continue;
    else if (k === 'class') el.className = `${el.className} ${v}`.trim();
    // A string sets the whole declaration, custom properties included.
    else if (k === 'style') typeof v === 'string' ? (el.style.cssText = v) : Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.includes('-') || k === 'role' || k === 'for' || k === 'list') el.setAttribute(k, v === true ? '' : v);
    else el[k] = v;
  }
  append(el, kids);
  return el;
}

/** Appends children, skipping the empty ones. */
export const add = (el, ...kids) => (append(el, kids), el);

export const clear = (el) => {
  el.replaceChildren();
  return el;
};

export const mount = (el, ...kids) => {
  const frag = document.createDocumentFragment();
  append(frag, kids);
  el.replaceChildren(frag);
  return el;
};

export const isTyping = (target = document.activeElement) => !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function toast(message, { error = false } = {}) {
  const el = h('div.toast', { class: error ? 'is-error' : '' }, message);
  document.getElementById('toasts').append(el);
  const leave = () => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 180);
  };
  // Its button did what it offered, so it has nothing more to say.
  el.addEventListener('click', (e) => e.target.closest('button') && leave());
  setTimeout(leave, error ? 5200 : message?.nodeType ? 6000 : 2600);
}

/** Runs an action and shows its failure as a toast instead of losing it in the console. */
export async function attempt(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(e.message, { error: true });
    return undefined;
  }
}

export { closeMenu, menu } from './menu.js';

/** A modal dialog. Returns `{el, close}`; Escape and a click outside close it. */
export function dialog(title, ...body) {
  const box = h('div.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), body);
  const scrim = h('div.scrim', { onpointerdown: (e) => e.target === scrim && close() }, box);
  const key = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
  function close() {
    removeEventListener('keydown', key, true);
    scrim.remove();
  }
  addEventListener('keydown', key, true);
  document.body.append(scrim);
  (box.querySelector('textarea, input, select') || box.querySelector('button'))?.focus();
  return { el: box, close };
}

export const copy = (text, done = 'Copied') => navigator.clipboard.writeText(text).then(() => toast(done));
