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
    if (v == null || v === false) continue;
    if (k === 'class') el.className = `${el.className} ${v}`.trim();
    else if (k === 'style') Object.assign(el.style, v);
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
  el.replaceChildren();
  append(el, kids);
  return el;
};

export const isTyping = (target = document.activeElement) => !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function toast(message, { error = false } = {}) {
  const el = h('div.toast', { class: error ? 'is-error' : '' }, message);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), error ? 5200 : 2600);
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

let openMenu = null;
export function closeMenu() {
  openMenu?.remove();
  openMenu = null;
}

/** A small menu under `anchor`. Items are `{label, kbd, run}` or '-' for a rule. */
export function menu(anchor, items) {
  closeMenu();
  const el = h(
    'div.menu',
    { role: 'menu' },
    items.map((it) =>
      it === '-'
        ? h('hr')
        : h(
            'button',
            {
              role: 'menuitem',
              onclick: () => {
                closeMenu();
                it.run();
              },
            },
            h('span', {}, it.label),
            it.kbd ? h('kbd', {}, it.kbd) : null,
          ),
    ),
  );
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  el.style.top = `${r.bottom + 4}px`;
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
  openMenu = el;
  setTimeout(() => addEventListener('pointerdown', (e) => !el.contains(e.target) && closeMenu(), { once: true, capture: true }));
  el.querySelector('button')?.focus();
  return el;
}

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
