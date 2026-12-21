import { h } from './dom.js';
import { icon } from './icons.js';

/**
 * Small menus, under a button or at the pointer. A row is `{label, kbd, run,
 * disabled, danger, checked}`, `{label, items}` for a menu beside it, or '-'
 * for a rule; falsy rows are left out, and so are rules with nothing between
 * them. One menu is open at a time.
 */

const panels = []; // the open menu, then the submenu of each level
let outside = null;
let timer = 0;
let hover = 0;
let onClosed = null;

export function closeMenu() {
  clearTimeout(timer);
  clearTimeout(hover);
  if (outside) removeEventListener('pointerdown', outside, true);
  outside = null;
  cut(0);
  const cb = onClosed;
  onClosed = null;
  cb?.();
}

/** Closes the menus from a level on. */
function cut(level) {
  for (const p of panels.splice(level)) {
    p.from?.setAttribute('aria-expanded', 'false');
    p.el.remove();
  }
}

const tidy = (items) => items.filter(Boolean).filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'));

function openSub(row, items, level, focus) {
  if (panels[level]?.from === row) return focus && first(panels[level].el);
  cut(level);
  row.setAttribute('aria-expanded', 'true');
  const el = panel(items, level);
  panels.push({ el, from: row });
  document.body.append(el);
  const r = row.getBoundingClientRect();
  const right = r.right + 2 + el.offsetWidth <= innerWidth - 8;
  el.style.left = `${Math.round(right ? r.right + 2 : Math.max(8, r.left - 2 - el.offsetWidth))}px`;
  el.style.top = `${Math.round(Math.max(8, Math.min(r.top - 5, innerHeight - el.offsetHeight - 8)))}px`;
  el.style.setProperty('--origin', `${right ? 'left' : 'right'} top`);
  if (focus) first(el);
}

const rows = (el) => [...el.querySelectorAll('button:not(:disabled)')];
const first = (el) => rows(el)[0]?.focus();

function panel(items, level) {
  const list = tidy(items);
  const checks = list.some((it) => it.checked !== undefined);
  const el = h(
    'div.menu',
    { role: 'menu', tabIndex: -1, class: checks ? 'has-checks' : '' },
    list.map((it) => {
      if (it === '-') return h('hr');
      const sub = it.items && tidy(it.items);
      const row = h(
        'button',
        {
          role: it.checked === undefined ? 'menuitem' : 'menuitemradio',
          disabled: !!it.disabled || (sub && !sub.length),
          class: it.danger ? 'is-danger' : '',
          'aria-haspopup': sub ? 'menu' : null,
          'aria-expanded': sub ? 'false' : null,
          'aria-checked': it.checked === undefined ? null : String(!!it.checked),
          onclick: () => (sub ? openSub(row, sub, level + 1, true) : (closeMenu(), it.run())),
        },
        checks ? h('span.menu-check', {}, it.checked ? icon('check', 13) : null) : null,
        h('span.menu-label', {}, it.label),
        sub ? icon('chevron', 11) : it.kbd ? h('kbd', {}, it.kbd) : null,
      );
      // Resting on a row opens its menu, or closes one left open; crossing a row on the way there does not.
      row.addEventListener('pointerenter', () => {
        clearTimeout(hover);
        if (sub ? panels[level + 1]?.from !== row : panels[level + 1]) hover = setTimeout(() => (sub ? openSub(row, sub, level + 1) : cut(level + 1)), sub && !panels[level + 1] ? 70 : 180);
      });
      row.menuOf = sub;
      return row;
    }),
  );
  if (level) el.addEventListener('pointerenter', () => clearTimeout(hover));
  el.addEventListener('keydown', (e) => {
    const all = rows(el);
    const i = all.indexOf(document.activeElement);
    const go = (n) => all[n]?.focus();
    const to = { ArrowDown: i < 0 ? 0 : (i + 1) % all.length, ArrowUp: i < 0 ? all.length - 1 : (i + all.length - 1) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) go(to);
    else if (e.key === 'ArrowRight' && all[i]?.menuOf) openSub(all[i], all[i].menuOf, level + 1, true);
    else if (e.key === 'ArrowLeft' && level) {
      const { from } = panels[level];
      cut(level);
      from.focus();
    } else if (e.key === 'Escape') closeMenu();
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) {
      // Typing a letter moves to the next row that starts with it.
      [...all.slice(i + 1), ...all.slice(0, i + 1)].find((b) => b.querySelector('.menu-label').textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  return el;
}

export function menu(anchor, items, { onClose } = {}) {
  closeMenu();
  onClosed = onClose || null;
  const el = panel(items, 0);
  panels.push({ el });
  document.body.append(el);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y - 4, top: anchor.y };
  const up = r.bottom + 4 + el.offsetHeight > innerHeight - 8;
  const top = up ? Math.max(8, (anchor.getBoundingClientRect ? r.top - 4 : r.top) - el.offsetHeight) : r.bottom + 4;
  const left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8));
  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
  // It grows from the corner nearest what opened it.
  el.style.setProperty('--origin', `${left < r.left - 20 ? 'right' : 'left'} ${up ? 'bottom' : 'top'}`);
  const mine = (outside = (e) => panels.some((p) => p.el.contains(e.target)) || closeMenu());
  removeEventListener('pointerdown', mine, true);
  timer = setTimeout(() => outside === mine && addEventListener('pointerdown', mine, true));
  // Focus the menu itself: no row looks chosen until the pointer or a key picks one.
  el.focus();
  return el;
}
