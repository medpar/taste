import { sha1 } from './util.js';

/**
 * What a page looks like and says, element by element: `{place: mark}`, where
 * the place is the element's path in the tree and the mark a short hash of its
 * own text, its box inside its parent and the styles people see. Two captures
 * with the same marks are the same screen, and a change made only in CSS (a
 * gap, a colour, a size) counts as a change too.
 */
const MARKS = `(() => {
  const SEEN = ['color', 'backgroundColor', 'backgroundImage', 'fontSize', 'fontWeight', 'fontFamily', 'letterSpacing', 'lineHeight', 'fontVariantNumeric', 'borderRadius', 'borderTopColor', 'borderTopWidth', 'boxShadow', 'opacity', 'textTransform'];
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|NEXT-ROUTE-ANNOUNCER)$/;
  const hash = (s) => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const out = {};
  const walk = (el, place, box, depth) => {
    const r = el.getBoundingClientRect();
    let s = el.tagName;
    for (const n of el.childNodes) if (n.nodeType === 3) s += n.data.trim() + '|';
    // An element still animating (a spinner, a pulse) looks different at every capture: only its place in the tree counts.
    if (!el.getAnimations().length) {
      const cs = getComputedStyle(el);
      s += [r.x - box.x, r.y - box.y, r.width, r.height].map(Math.round) + ' ' + SEEN.map((k) => cs[k]).join('|');
      if (el.tagName === 'IMG') s += el.currentSrc.split('?')[0];
    }
    out[place] = hash(s);
    if (depth > 40) return;
    let i = 0;
    for (const c of el.children) if (!SKIP.test(c.tagName) && !c.hasAttribute('data-taste')) walk(c, place + '.' + (i++).toString(36), r, depth + 1);
  };
  walk(document.body, '', { x: 0, y: 0 }, 0);
  return out;
})()`;

export const marks = (page) => page.eval(MARKS);

/** The marks as one hash. Its prefix is the version of the marks; a hash from another version is not compared. */
export const SIG = '3:';
export const signature = (m) => SIG + sha1(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1)).join('\n'));

/** The places two captures differ in. */
export function differences(a, b) {
  const out = [];
  for (const k of Object.keys(a)) if (a[k] !== b[k]) out.push(k);
  for (const k of Object.keys(b)) if (!(k in a)) out.push(k);
  return out;
}

/**
 * What moves by itself, from two loads of one page: the places that differ,
 * and `<place>.*` for an element whose children come and go.
 */
export const moves = (a, b) => [...new Set(differences(a, b).map((p) => (p in a && p in b ? p : `${p.slice(0, p.lastIndexOf('.'))}.*`)))];

/** The places that are not among those `moving` names. */
export function settled(places, moving) {
  const set = new Set(moving);
  const inside = (p) => {
    for (let i = p.lastIndexOf('.'); i >= 0; i = i ? p.lastIndexOf('.', i - 1) : -1) if (set.has(`${p.slice(0, i)}.*`)) return true;
    return false;
  };
  return places.filter((p) => !set.has(p) && !inside(p));
}

/**
 * Serialises the rendered page into static HTML and CSS: scripts dropped,
 * form state kept. Each stylesheet is kept as its source says it, with its
 * url()s made site-absolute: the CSSOM loses declarations such as a `font`
 * shorthand that uses var() next to one of its longhands. The CSSOM is read
 * only for sheets with no source text, such as rules a script inserted.
 */
const SNAPSHOT = `(async () => {
  const rebase = (css, base) => css.replace(/url\\(\\s*(['"]?)([^'")]+)\\1\\s*\\)/g, (all, q, u) => {
    if (/^(data:|blob:|#|[a-z]+:\\/\\/)/i.test(u.trim()) && !u.startsWith(location.origin)) return all;
    try { return 'url(' + q + new URL(u.trim(), base).href.replace(location.origin, '') + q + ')'; } catch { return all; }
  });
  const fromCssom = (sheet) => { try { return [...sheet.cssRules].map((r) => r.cssText).join('\\n'); } catch { return ''; } };
  const sheets = (await Promise.all([...document.styleSheets].map(async (sheet) => {
    const node = sheet.ownerNode;
    let text = '';
    if (sheet.href) {
      try { const r = await fetch(sheet.href); if (r.ok) text = rebase(await r.text(), sheet.href); } catch {}
    } else if (node && node.textContent && node.textContent.trim()) text = rebase(node.textContent, location.href);
    // A sheet whose source holds fewer rules than it has now was added to by a script: the CSSOM has them all.
    let count = 0;
    try { count = sheet.cssRules.length; } catch {}
    if (!text || (!sheet.href && count > (text.match(/\\}/g) || []).length)) text = fromCssom(sheet) || text;
    return text;
  }))).filter(Boolean);
  const body = document.body.cloneNode(true);
  for (const el of body.querySelectorAll('script, noscript, template, iframe, link, next-route-announcer, [data-taste]')) el.remove();
  const live = document.body.querySelectorAll('input, textarea, select');
  body.querySelectorAll('input, textarea, select').forEach((el, i) => {
    const src = live[i];
    if (!src) return;
    if (el.tagName === 'INPUT' && (src.type === 'checkbox' || src.type === 'radio')) src.checked ? el.setAttribute('checked', '') : el.removeAttribute('checked');
    else if (el.tagName === 'INPUT') el.setAttribute('value', src.value);
    else if (el.tagName === 'TEXTAREA') el.textContent = src.value;
    else for (const o of el.options) o.value === src.value ? o.setAttribute('selected', '') : o.removeAttribute('selected');
  });
  for (const el of body.querySelectorAll('*')) {
    for (const a of [...el.attributes]) if (/^on|^data-tl$/.test(a.name)) el.removeAttribute(a.name);
  }
  for (const el of body.querySelectorAll('img[src], source[src], video[src]')) el.setAttribute('src', new URL(el.getAttribute('src'), location.href).href.replace(location.origin, ''));
  const attrs = (el) => [...el.attributes].filter((a) => a.name !== 'data-tl').map((a) => a.name + '="' + a.value.replace(/"/g, '&quot;') + '"').join(' ');
  return { html: body.innerHTML, css: sheets.join('\\n\\n'), htmlAttrs: attrs(document.documentElement), bodyAttrs: attrs(document.body), title: document.title };
})()`;

export const snapshot = (page) => page.eval(SNAPSHOT);
