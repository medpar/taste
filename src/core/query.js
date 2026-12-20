/**
 * Questions asked of a rendered screen, for the node tools: which elements a
 * reference names, their boxes, children, matching styles, fonts and images.
 * Each function returns an expression that runs inside a headless render of
 * the screen (Shooter.evaluate) and returns plain JSON.
 *
 * A node is named by a CSS selector, or by `@line:offset` (exact: where its
 * opening tag starts in the file) or `@line` (the first element starting on
 * that line). The layer tree prints the `@line:offset` of every element.
 */

/** The CSS selector for a node reference. */
export function toSelector(ref) {
  const s = String(ref || '').trim();
  let m = /^@(\d+):(\d+)$/.exec(s);
  if (m) return `[data-tl="${m[1]}:${m[2]}"]`;
  m = /^@(\d+)$/.exec(s);
  if (m) return `[data-tl^="${m[1]}:"]`;
  return s;
}

/** Shared helpers, defined once at the top of every expression. */
const HELPERS = `
  const clean = (s) => (s || '').trim().replace(/\\s+/g, ' ');
  const refOf = (el) => { const tl = el.getAttribute && el.getAttribute('data-tl'); return tl ? '@' + tl : null; };
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const shown = (el) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BR|HEAD)$/.test(el.tagName);
  const hasShownChild = (el) => { for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (shown(c)) return true; return false; };
  const summary = (el) => {
    const cls = typeof el.className === 'string' ? clean(el.className) : '';
    const kids = [...el.children].filter(shown);
    return { ref: refOf(el), tag: el.tagName.toLowerCase(), cls, layer: el.getAttribute('data-layer') || el.getAttribute('layer-name') || '', id: el.id || '', text: kids.length ? '' : clean(el.textContent).slice(0, 200), ...box(el), children: kids.length };
  };
  const pick = (sel, all) => {
    let list;
    try { list = [...document.querySelectorAll(sel)]; } catch (e) { return { error: 'Not a valid selector: ' + sel }; }
    // An edit earlier in the line moves offsets; the one element that starts on the same line is still the one meant.
    const m = !list.length && /^\\[data-tl="(\\d+):\\d+"\\]$/.exec(sel);
    if (m) {
      list = [...document.querySelectorAll('[data-tl^="' + m[1] + ':"]')];
      if (list.length > 1) return { error: 'The file changed since this reference was read, and line ' + m[1] + ' has ' + list.length + ' elements. Read the tree again.' };
    }
    return all ? list : list.slice(0, 1);
  };
  const glob = (pattern, value) => {
    const parts = String(pattern).toLowerCase().split('*');
    const v = String(value).toLowerCase();
    if (parts.length === 1) return v === parts[0];
    if (!v.startsWith(parts[0]) || !v.endsWith(parts[parts.length - 1])) return false;
    let at = parts[0].length;
    for (const part of parts.slice(1, -1)) { const i = v.indexOf(part, at); if (i < 0) return false; at = i + part.length; }
    return at <= v.length - parts[parts.length - 1].length;
  };
`;

const withSelectors = (refs) => JSON.stringify(refs.map((ref) => ({ ref, sel: toSelector(ref) })));

/** Every element each reference names: tag, box, own text, parent and children. `all` returns every match. */
export function nodesExpression(refs, { all = false } = {}) {
  return `(() => {${HELPERS}
    return ${withSelectors(refs)}.map(({ ref, sel }) => {
      const els = pick(sel, ${all});
      if (els.error) return { ref, error: els.error };
      if (!els.length) return { ref, error: 'No element matches ' + ref };
      return { ref, nodes: els.map((el) => {
        const s = summary(el);
        const p = el.parentElement;
        const inner = el.getAttribute('style') || '';
        return { ...s, style: inner, parent: p && p !== document.body ? (refOf(p) || p.tagName.toLowerCase()) : 'body', kids: [...el.children].filter(shown).slice(0, 40).map((c) => refOf(c) || c.tagName.toLowerCase()), src: el.currentSrc || el.getAttribute('src') || '' };
      }) };
    });
  })()`;
}

/** The direct children of each reference (`body` for the screen's top level). */
export function childrenExpression(refs) {
  return `(() => {${HELPERS}
    return ${withSelectors(refs)}.map(({ ref, sel }) => {
      const el = ref === 'body' ? document.body : pick(sel, false)[0];
      if (!el || el.error) return { ref, error: 'No element matches ' + ref };
      const parent = box(el);
      return { ref, children: [...el.children].filter(shown).map((c) => { const s = summary(c); return { ...s, rx: s.x - parent.x, ry: s.y - parent.y }; }) };
    });
  })()`;
}

/** Visual properties a wildcard style name is matched against. Checking all 300 computed properties would be slow. */
const PROPS = [
  'color', 'background-color', 'background-image', 'border-top-color', 'border-bottom-color', 'border-left-color', 'border-right-color', 'outline-color', 'fill', 'stroke',
  'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-align',
  'width', 'height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-bottom', 'gap', 'row-gap', 'column-gap',
  'border-top-width', 'border-radius', 'border-top-left-radius', 'box-shadow', 'opacity', 'display', 'flex-direction', 'align-items', 'justify-content', 'position',
];

/**
 * Elements whose text and computed styles match. Filters are `{styleName,
 * styleValue}`, AND-combined; both accept `*` wildcards, colours match by
 * equivalence and a token (`--name` or `var(--name)`) matches the value it
 * resolves to.
 */
export function findExpression({ textValue, filters = [], within, max = 200 }) {
  return `(() => {${HELPERS}
    const camel = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
    const PROPS = ${JSON.stringify(PROPS)};
    const rawFilters = ${JSON.stringify(filters)}.map((f) => ({ name: f.styleName ? camel(f.styleName).toLowerCase() : '*', value: f.styleValue == null ? '*' : String(f.styleValue) }));
    const text = ${JSON.stringify(textValue || '')};
    const root = ${within ? `pick(${JSON.stringify(toSelector(within))}, false)[0]` : 'document.body'};
    if (!root || root.error) return { error: ${JSON.stringify(`No element matches ${within}`)} };
    if (!text && !rawFilters.length) return { total: 0, nodes: [] };
    // Pre-expand filter property names and resolve expected values once instead of per DOM node.
    const probe = rawFilters.length ? document.createElement('div') : null;
    if (probe) {
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
      document.body.append(probe);
    }
    const norm = (v, prop) => {
      const raw = String(v).trim();
      const token = /^(var\\()?(--[\\w-]+)\\)?$/.exec(raw);
      const value = token ? 'var(' + token[2] + ')' : raw;
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
      const p = /color|fill|stroke/.test(prop || '') || !prop ? 'color' : prop;
      probe.style.setProperty(p, value);
      if (!probe.style.getPropertyValue(p)) return { token: null, value: raw, color: false };
      const out = getComputedStyle(probe).getPropertyValue(p);
      return { token: token ? token[2] : null, value: out || raw, color: p === 'color' };
    };
    const filters = rawFilters.map((f) => {
      const names = f.name.includes('*') ? PROPS.filter((p) => glob(f.name, p)) : [f.name];
      const any = f.value === '*';
      const wildcard = !any && f.value.includes('*') && !f.value.startsWith('--') && !f.value.startsWith('var(');
      const checks = names.map((n) => ({ n, want: any || wildcard ? null : norm(f.value, n) }));
      return { value: f.value, any, wildcard, checks };
    });
    if (probe) probe.remove();
    const out = [];
    let total = 0;
    for (const el of root.querySelectorAll('*')) {
      if (!shown(el)) continue;
      const matched = [];
      if (text) {
        if (hasShownChild(el)) continue;
        const t = clean(el.textContent);
        if (!t || !glob(text, t)) continue;
        matched.push({ textValue: t.slice(0, 120) });
      }
      let ok = true;
      if (filters.length) {
        const cs = getComputedStyle(el);
        for (const f of filters) {
          let hit = null;
          for (const { n, want } of f.checks) {
            const have = cs.getPropertyValue(n);
            if (!have) continue;
            if (f.any) { if (!/^(none|normal|auto|0px|rgba\\(0, 0, 0, 0\\))$/.test(have)) { hit = { styleName: n, styleValue: have }; break; } continue; }
            if (f.wildcard) { if (glob(f.value, have)) { hit = { styleName: n, styleValue: have }; break; } continue; }
            if (have === want.value || (want.color && have.includes(want.value))) { hit = { styleName: n, styleValue: want.token ? 'var(' + want.token + ')' : have }; break; }
          }
          if (!hit) { ok = false; break; }
          matched.push(hit);
        }
      }
      if (!ok) continue;
      total++;
      if (out.length < ${max}) out.push({ ...summary(el), parent: el.parentElement && el.parentElement !== document.body ? refOf(el.parentElement) : 'body', matched });
    }
    return { total, nodes: out };
  })()`;
}

/** Font families the screen uses, how many elements use each, and whether the browser has each one. */
export function fontsExpression(families = []) {
  return `(async () => {
    await document.fonts.ready;
    const used = new Map();
    for (const el of document.body.querySelectorAll('*')) {
      let hasText = false;
      for (let n = el.firstChild; n; n = n.nextSibling) { if (n.nodeType === 3 && n.textContent.trim()) { hasText = true; break; } }
      if (!hasText) continue;
      const cs = getComputedStyle(el);
      const first = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
      const k = used.get(first) || { family: first, stack: cs.fontFamily, elements: 0, weights: new Set() };
      k.elements++;
      k.weights.add(cs.fontWeight);
      used.set(first, k);
    }
    const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => ({ family: f.family.replace(/^["']|["']$/g, ''), weight: f.weight, style: f.style }));
    // A family is there when text set in it measures differently from the fallback it would get otherwise.
    const ctx = document.createElement('canvas').getContext('2d');
    const width = (font) => { ctx.font = font; return ctx.measureText('mmmmmmmmmmlli WQ@#0123456789').width; };
    const bases = ['monospace', 'serif', 'sans-serif'].map((b) => [b, width('32px ' + b)]);
    const generic = /^(-apple-system|system-ui|BlinkMacSystemFont|ui-sans-serif|ui-serif|ui-monospace|sans-serif|serif|monospace|cursive|fantasy)$/i;
    const seen = new Map();
    const has = (fam) => {
      const k = fam.toLowerCase();
      if (seen.has(k)) return seen.get(k);
      const res = generic.test(fam) ? 'system' : loaded.some((f) => f.family.toLowerCase() === k) ? 'loaded' : bases.some(([b, bw]) => width('32px "' + fam + '", ' + b) !== bw) ? 'installed' : '';
      seen.set(k, res);
      return res;
    };
    const asked = ${JSON.stringify(families)}.map((f) => ({ family: f, available: has(f), faces: loaded.filter((x) => x.family.toLowerCase() === f.toLowerCase()) }));
    return { used: [...used.values()].map((u) => ({ family: u.family, stack: u.stack, elements: u.elements, weights: [...u.weights].sort(), available: has(u.family) })), asked };
  })()`;
}

/** The image an element shows: an <img> source, an SVG, or a CSS background image. */
export function imageExpression(ref) {
  return `(() => {${HELPERS}
    const el = pick(${JSON.stringify(toSelector(ref))}, false)[0];
    if (!el || el.error) return { error: ${JSON.stringify(`No element matches ${ref}`)} };
    if (el.tagName === 'IMG') return { kind: 'img', src: el.currentSrc || el.src, natural: [el.naturalWidth, el.naturalHeight] };
    if (el.tagName.toLowerCase() === 'svg') return { kind: 'svg', markup: el.outerHTML.slice(0, 20000) };
    const bg = getComputedStyle(el).backgroundImage;
    const m = /url\\(["']?([^"')]+)["']?\\)/.exec(bg || '');
    return m ? { kind: 'background', src: new URL(m[1], location.href).href } : { error: 'This element has no image fill.' };
  })()`;
}
