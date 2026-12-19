import { sha1 } from './util.js';

/** What a page looks like and says, reduced to a hash. Two captures with the same hash are the same screen. */
const SIGNATURE = `(() => {
  const walk = (el, depth) => {
    if (depth > 40 || !el) return '';
    const cls = typeof el.className === 'string' ? el.className : '';
    let s = '<' + el.tagName + (cls ? '.' + cls : '') + '>';
    for (const c of el.children) s += walk(c, depth + 1);
    return s;
  };
  return walk(document.body, 0) + '\\n' + (document.body.innerText || '');
})()`;

export const signature = async (page) => sha1(await page.eval(SIGNATURE));

/**
 * Serialises the rendered page into static HTML and CSS: scripts dropped,
 * form state kept, every stylesheet read through the CSSOM so rules injected
 * at runtime are included.
 */
const SNAPSHOT = `(async () => {
  const sheets = [];
  for (const sheet of document.styleSheets) {
    try {
      sheets.push([...sheet.cssRules].map((r) => r.cssText).join('\\n'));
    } catch {
      if (sheet.href) try { sheets.push(await (await fetch(sheet.href)).text()); } catch {}
    }
  }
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
