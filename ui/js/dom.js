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
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 180);
  }, error ? 5200 : message?.nodeType ? 6000 : 2600);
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
let menuOutside = null;
let menuTimer = 0;
let menuOnClose = null;
export function closeMenu() {
  if (menuTimer) {
    clearTimeout(menuTimer);
    menuTimer = 0;
  }
  if (menuOutside) {
    removeEventListener('pointerdown', menuOutside, true);
    menuOutside = null;
  }
  openMenu?.remove();
  openMenu = null;
  const cb = menuOnClose;
  menuOnClose = null;
  cb?.();
}

/**
 * A small menu under `anchor` (an element) or at a point (`{x, y}`, for a
 * right-click). Items are `{label, kbd, run, disabled, danger}` or '-' for a
 * rule; falsy items are left out, and so are rules with nothing between them.
 */
export function menu(anchor, items, { onClose } = {}) {
  closeMenu();
  menuOnClose = onClose || null;
  const list = items.filter(Boolean).filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'));
  const el = h(
    'div.menu',
    { role: 'menu', tabIndex: -1 },
    list.map((it) =>
      it === '-'
        ? h('hr')
        : h(
            'button',
            {
              role: 'menuitem',
              disabled: !!it.disabled,
              class: it.danger ? 'is-danger' : '',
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
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y - 4, top: anchor.y };
  const up = r.bottom + 4 + el.offsetHeight > innerHeight - 8;
  const top = up ? Math.max(8, (anchor.getBoundingClientRect ? r.top - 4 : r.top) - el.offsetHeight) : r.bottom + 4;
  const left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8));
  el.style.top = `${top}px`;
  el.style.left = `${left}px`;
  // It grows from the corner nearest what opened it.
  el.style.setProperty('--origin', `${left < r.left - 20 ? 'right' : 'left'} ${up ? 'bottom' : 'top'}`);
  openMenu = el;
  menuOutside = (e) => {
    if (!el.contains(e.target)) closeMenu();
  };
  menuTimer = setTimeout(() => {
    menuTimer = 0;
    if (openMenu === el && menuOutside) addEventListener('pointerdown', menuOutside, true);
  });
  el.addEventListener('keydown', (e) => {
    const all = [...el.querySelectorAll('button:not(:disabled)')];
    const i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      all[i < 0 ? (e.key === 'ArrowDown' ? 0 : all.length - 1) : (i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      (e.key === 'Home' ? all[0] : all.at(-1))?.focus();
    } else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) {
      // Typing a letter moves to the next item that starts with it.
      const next = [...all.slice(i + 1), ...all.slice(0, i + 1)].find((b) => b.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()));
      next?.focus();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
    }
  });
  // Focus the menu itself: no item looks chosen until the pointer or a key picks one.
  el.focus();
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
