/**
 * Reading a rendered screen as text, for agents: a compact layer tree, and the
 * computed styles of one element with the tokens its values match. Both run
 * inside a headless render of the screen (see Shooter.evaluate), so they work
 * the same for drafts and for live screens of the running app.
 */

const STYLE = [
  'display', 'position', 'flex-direction', 'flex-wrap', 'align-items', 'justify-content', 'gap', 'grid-template-columns',
  'width', 'height', 'padding', 'margin', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing',
  'text-transform', 'text-align', 'color', 'background-color', 'background-image', 'border', 'border-radius', 'box-shadow', 'opacity',
];

/** An expression that returns the layer tree under `selector` (the body by default), `depth` levels deep. */
export function treeExpression(selector, depth = 6, max = 400) {
  return `(() => {
    const root = ${selector ? `document.querySelector(${JSON.stringify(selector)})` : 'document.body'};
    if (!root) return { error: 'No element matches ${String(selector || '').replace(/['\\]/g, '')}' };
    const out = [];
    const clean = (s) => (s || '').trim().replace(/\\s+/g, ' ');
    const jsx = !!document.querySelector('#root [data-tl]');
    const hasTl = new Set();
    if (jsx) {
      for (const t of root.querySelectorAll('[data-tl]')) {
        for (let p = t.parentElement; p && p !== root; p = p.parentElement) {
          if (hasTl.has(p)) break;
          hasTl.add(p);
        }
      }
    }
    // Wrappers drawn by a kit component cost no depth when the screen's own elements sit inside them.
    const walk = (el, d, b = d) => {
      for (const c of el.children) {
        if (out.length >= ${max}) return;
        if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BR)$/.test(c.tagName)) continue;
        const r = c.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const own = c.children.length === 0 ? clean(c.textContent).slice(0, 60) : '';
        const cls = typeof c.className === 'string' ? clean(c.className).split(' ').slice(0, 3).join('.') : '';
        const tl = c.getAttribute('data-tl');
        out.push({ d, tag: c.tagName.toLowerCase(), cls, layer: c.getAttribute('data-layer') || c.getAttribute('layer-name') || '', text: own, w: Math.round(r.width), h: Math.round(r.height), line: tl ? parseInt(tl, 10) : null, tl, kids: c.children.length });
        // Inside a JSX screen, what a component draws on its own stays folded, unless the tree starts there.
        const drawn = !tl && jsx && !hasTl.has(c) && c !== root;
        const budget = tl || drawn ? b + 1 : b;
        if (budget < ${depth} && !drawn && c.tagName !== 'svg') walk(c, d + 1, budget);
        else if (c.children.length && c.tagName !== 'svg') out[out.length - 1].more = c.querySelectorAll('*').length;
      }
    };
    walk(root, 0);
    return { nodes: out, truncated: out.length >= ${max} };
  })()`;
}

/** An expression that returns the computed styles of one or more selectors, resolving :root tokens once. */
export function stylesBatchExpression(selectors) {
  return `(() => {
    const sels = ${JSON.stringify(selectors)};
    const els = sels.map((sel) => document.querySelector(sel));
    if (!els.some(Boolean)) return sels.map(() => ({ error: 'No element matches the selector.' }));
    const props = ${JSON.stringify(STYLE)};
    // Every custom property defined on :root, resolved in one batched DOM pass.
    const names = new Set();
    const collect = (rules) => { for (const r of rules) { if (r.cssRules) collect(r.cssRules); if (r.style && /(^|,)\\s*(:root|html)\\s*(,|$)/.test(r.selectorText || '')) for (const n of r.style) if (n.startsWith('--')) names.add(n); } };
    for (const sheet of document.styleSheets) { try { collect(sheet.cssRules); } catch {} }
    const rootCs = getComputedStyle(document.documentElement);
    const list = [...names];
    const tokens = {};
    if (list.length) {
      const box = document.createElement('div');
      box.style.cssText = 'position:absolute;inset:0;visibility:hidden;pointer-events:none;color:rgb(0,0,0)';
      const probes = new Array(list.length);
      for (let i = 0; i < list.length; i++) {
        const d = document.createElement('div');
        d.style.cssText = 'position:absolute;color:var(' + list[i] + ');width:var(' + list[i] + ')';
        box.append(d);
        probes[i] = d;
      }
      document.body.append(box);
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        const pcs = getComputedStyle(probes[i]);
        const c = pcs.color;
        const w = pcs.width;
        const raw = rootCs.getPropertyValue(n).trim();
        const vals = new Set();
        if (c && (c !== 'rgb(0, 0, 0)' || /^#0{3,6}$|black/.test(raw))) vals.add(c);
        if (w && w !== 'auto' && /px$/.test(w) && raw) vals.add(w);
        if (raw) vals.add(raw);
        for (const v of vals) (tokens[v] = tokens[v] || []).push(n);
      }
      box.remove();
    }
    const HINT = [[/^(padding|margin|gap|width|height)$/, /space|spacing|gap|size|inset|pad|container|layout/], [/radius/, /radius|round|corner/], [/^font-size$/, /text|font|size|type/], [/line-height/, /leading|line/], [/letter-spacing/, /tracking|letter/], [/color|border|background|shadow/, /./]];
    return els.map((el) => {
      if (!el) return { error: 'No element matches the selector.' };
      const cs = getComputedStyle(el);
      const styles = {};
      for (const p of props) {
        const v = cs.getPropertyValue(p);
        if (v && !/^(none|normal|auto|0px|rgba\\(0, 0, 0, 0\\)|0px none .*|static|nowrap|start|visible)$/.test(v)) styles[p] = v;
      }
      if (!/flex/.test(styles.display || '')) for (const p of ['flex-direction', 'flex-wrap']) delete styles[p];
      if (!/flex|grid/.test(styles.display || '')) for (const p of ['align-items', 'justify-content', 'gap']) delete styles[p];
      if (styles.opacity === '1') delete styles.opacity;
      const match = {};
      for (const [p, v] of Object.entries(styles)) {
        const hits = new Set();
        for (const part of [v, ...v.split(/\\s+(?![^(]*\\))/)]) for (const n of tokens[part] || []) hits.add(n);
        const hint = (HINT.find(([re]) => re.test(p)) || [])[1];
        const kind = hint ? [...hits].filter((n) => hint.test(n)) : [...hits];
        const matched = kind.length ? kind : p.startsWith('font-') || /width|height/.test(p) ? [] : [...hits];
        if (matched.length) match[p] = matched.slice(0, 3);
      }
      const r = el.getBoundingClientRect();
      const tl = el.getAttribute('data-tl');
      return { tag: el.tagName.toLowerCase(), classes: typeof el.className === 'string' ? el.className : '', inline: el.getAttribute('style') || '', text: el.children.length ? '' : (el.textContent || '').trim().slice(0, 80), rect: [Math.round(r.left + scrollX), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height)], line: tl ? parseInt(tl, 10) : null, styles, match };
    });
  })()`;
}

/** An expression that returns the computed styles of the element at `selector`, with matching tokens. */
export function stylesExpression(selector) {
  return `(${stylesBatchExpression([selector])})[0]`;
}

/** The tree as indented lines: `div.card [Card] 320x180 @12:340 "Text"`, where `@line:offset` names the element for the node tools. */
export function formatTree(item, r) {
  if (r.error) return r.error;
  const lines = [`${item.id}  (${item.kind}${item.kind === 'live' ? `, ${item.route || item.url}` : ''})`];
  for (const n of r.nodes) {
    const name = `${n.tag}${n.cls ? '.' + n.cls : ''}`;
    lines.push(`${'  '.repeat(n.d + 1)}${name}${n.layer ? ` [${n.layer}]` : ''} ${n.w}x${n.h}${n.tl ? ` @${n.tl}` : ''}${n.text ? ` "${n.text}"` : ''}${n.more ? ` (+${n.more} inside)` : ''}`);
  }
  if (r.truncated) lines.push('  … cut at 400 elements; pass a selector to look deeper');
  return lines.join('\n');
}

export function formatStyles(item, selector, r) {
  if (r.error) return r.error;
  const lines = [`${item.id} ${selector}`, `  <${r.tag}${r.classes ? ` class="${r.classes}"` : ''}>  ${r.rect[2]}x${r.rect[3]} at ${r.rect[0]},${r.rect[1]}${r.line ? `  line ${r.line}` : ''}`];
  if (r.text) lines.push(`  text  "${r.text}"`);
  if (r.inline) lines.push(`  style="${r.inline}"`);
  for (const [k, v] of Object.entries(r.styles)) lines.push(`  ${k}: ${v}${r.match[k] ? `   = ${r.match[k].map((n) => `var(${n})`).join(' | ')}` : ''}`);
  return lines.join('\n');
}
