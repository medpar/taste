import { sha1 } from './util.js';

/**
 * What a page looks like and says, reduced to a hash. Two captures with the
 * same hash are the same screen. Besides the tree and the text it takes each
 * element's box and the styles people see, so a change made only in CSS (a
 * gap, a colour, a size) counts as a change too.
 */
const SIGNATURE = `(() => {
  const SEEN = ['color', 'backgroundColor', 'fontSize', 'fontWeight', 'fontFamily', 'letterSpacing', 'lineHeight', 'fontVariantNumeric', 'borderRadius', 'borderTopColor', 'borderTopWidth', 'boxShadow', 'opacity', 'textTransform'];
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META)$/;
  const parts = [];
  const walk = (el, depth) => {
    if (depth > 40 || !el || SKIP.test(el.tagName)) return;
    const cls = typeof el.className === 'string' ? el.className : '';
    let s = '<' + el.tagName + (cls ? '.' + cls : '');
    // An element still animating (a spinner, a pulse) looks different at every capture: only its place in the tree counts.
    if (!el.getAnimations().length) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      s += ' ' + Math.round(r.x) + ',' + Math.round(r.y + scrollY) + ',' + Math.round(r.width) + ',' + Math.round(r.height) + ' ' + SEEN.map((k) => cs[k]).join('|');
    }
    parts.push(s + '>');
    for (const c of el.children) walk(c, depth + 1);
  };
  walk(document.body, 0);
  return parts.join('') + '\\n' + (document.body.innerText || '');
})()`;

export const SIG = '2:'; // the version of the signature; a hash from another version is not compared
export const signature = async (page) => SIG + sha1(await page.eval(SIGNATURE));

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
