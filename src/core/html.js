import { escapeHtml } from './util.js';

const NO_LINE = new Set(['html', 'head', 'body', 'meta', 'link', 'title', 'script', 'style', 'base', 'br']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const OPEN_TAG_RE = /<([a-zA-Z][\w:-]*)/y;

/**
 * Adds `data-tl="<line>:<offset>"` to every opening tag, so a comment on an
 * element can tell the agent which line of the screen file it came from, and
 * an edit made on the canvas can find the tag again. The source is copied
 * through untouched otherwise.
 */
export function annotateLines(src) {
  let lower = null;
  const n = src.length;
  const parts = [];
  let i = 0;
  let line = 1;
  // Track the next newline once monotonically so files without newlines stay strictly O(N).
  let nextNl = src.indexOf('\n');
  const advanceLines = (to) => {
    while (nextNl !== -1 && nextNl < to) {
      line++;
      nextNl = src.indexOf('\n', nextNl + 1);
    }
  };
  const take = (end) => {
    if (end <= i) return;
    advanceLines(end);
    parts.push(src.slice(i, end));
    i = end;
  };
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      take(n);
      break;
    }
    take(lt);
    if (src.startsWith('<!--', i)) {
      const e = src.indexOf('-->', i + 4);
      take(e < 0 ? n : e + 3);
      continue;
    }
    OPEN_TAG_RE.lastIndex = i;
    const m = OPEN_TAG_RE.exec(src);
    if (!m) {
      // A closing tag, a doctype, or a stray "<" in text.
      const e = src.indexOf('>', i);
      take(e < 0 ? n : e + 1);
      continue;
    }
    const tag = m[1].toLowerCase();
    const startLine = line;
    const at = i;
    let j = i + m[0].length;
    let quote = 0;
    for (; j < n; j++) {
      const ch = src.charCodeAt(j);
      if (quote) {
        if (ch === quote) quote = 0;
      } else if (ch === 34 || ch === 39) quote = ch;
      else if (ch === 62) break;
    }
    if (j >= n) {
      take(n);
      break;
    }
    const selfClose = src.charCodeAt(j - 1) === 47; // '/'
    const headEnd = selfClose ? j - 1 : j;
    const head = src.slice(i, headEnd);
    const skip = NO_LINE.has(tag) || head.includes('data-tl=');
    advanceLines(j + 1);
    if (skip) parts.push(src.slice(i, j + 1));
    else parts.push(head, ` data-tl="${startLine}:${at}"`, src.slice(headEnd, j + 1));
    i = j + 1;
    if (RAW.has(tag) && !selfClose) {
      lower ??= src.toLowerCase();
      const close = lower.indexOf('</' + tag, i);
      take(close < 0 ? n : close);
    }
  }
  return parts.join('');
}

const HTML_TAGS = new Set(
  'a abbr address article aside audio b blockquote button canvas caption code col dd details dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i iframe img input kbd label legend li main mark nav ol optgroup option p picture pre progress section select small span strong sub summary sup svg table tbody td textarea tfoot th thead time tr u ul video path g circle rect line'.split(' '),
);

/** The JSX counterpart of `annotateLines`: host elements only, never components. */
export function annotateJsx(src) {
  const re = /<([a-z][a-z0-9]*)(?=[\s/>])/g;
  const parts = [];
  let last = 0;
  let line = 1;
  let nextNl = src.indexOf('\n');
  let m;
  while ((m = re.exec(src))) {
    if (!HTML_TAGS.has(m[1])) continue;
    const prev = src[m.index - 1];
    if (prev && /[\w$)\]]/.test(prev)) continue; // a generic or a comparison, not an element
    while (nextNl !== -1 && nextNl < m.index) {
      line++;
      nextNl = src.indexOf('\n', nextNl + 1);
    }
    const end = m.index + m[0].length;
    parts.push(src.slice(last, end), ` data-tl="${line}:${m.index}"`);
    last = end;
  }
  parts.push(src.slice(last));
  return parts.join('');
}

/**
 * Whether a screen is a whole page: only comments come before its doctype or
 * `<html>`. They are passed one by one: a single pattern for all of them
 * doubles its work with each comment, and a screen with forty never ends.
 */
export function isFullDocument(src) {
  const next = /\s*(?:(<!--)|<(?:!doctype|html)\b)?/iy;
  for (;;) {
    const m = next.exec(src);
    if (!m[1]) return m[0].trim() !== '';
    const end = src.indexOf('-->', next.lastIndex);
    if (end < 0) return false;
    next.lastIndex = end + 3;
  }
}

const agentTag = (version) => `<script src="/frame-agent.js"${version ? ` data-v="${version}"` : ''}></script>`;

/**
 * Wraps a screen fragment into a document. Project styles come first and the
 * tokens last, so a token edited in Taste overrides the value the app ships.
 */
export function wrapFragment({ body, title = '', styles = [], head = '', htmlAttrs = '', bodyAttrs = '', tokensVersion = 0, importMap = '', version = '' }) {
  const links = styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('\n');
  return `<!doctype html>
<html${htmlAttrs ? ' ' + htmlAttrs : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{margin:0}.taste-error{margin:0;padding:24px;font:12px/1.5 ui-monospace,Menlo,monospace;color:#b42318;white-space:pre-wrap}</style>
${links}
${head}
<link rel="stylesheet" href="/tokens.css?v=${tokensVersion}" data-taste-tokens>
${importMap}
</head>
<body${bodyAttrs ? ' ' + bodyAttrs : ''}>
${body}
${agentTag(version)}
</body>
</html>
`;
}

/** Adds the frame agent to a complete document that the project wrote itself. */
export function injectAgent(doc, version = '') {
  const tag = agentTag(version);
  const i = doc.toLowerCase().lastIndexOf('</body>');
  return i < 0 ? doc + tag : doc.slice(0, i) + tag + doc.slice(i);
}

const BLOCK = new Set(
  'address article aside blockquote body dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hr html li main nav ol p pre section table tbody td tfoot th thead tr ul svg'.split(' '),
);
const INDENTS = Array.from({ length: 13 }, (_, d) => '  '.repeat(d));
const TAG_NAME_RE = /^<\/?([a-zA-Z][\w:-]*)/;

/**
 * Breaks a one-line HTML dump into lines, one block element per line, so an
 * agent can edit it and a comment can point at a line. Whitespace is only
 * added between block-level tags, where it cannot change the rendering.
 * O(N) chunked builder.
 */
export function formatHtml(html) {
  const tokens = html.split(/(<[^>]+>)/).filter((t) => t !== '');
  const parts = [];
  let depth = 0;
  let raw = null;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (raw) {
      parts.push(t);
      if (t.toLowerCase() === `</${raw}>`) {
        if (BLOCK.has(raw)) depth = Math.max(0, depth - 1);
        raw = null;
      }
      continue;
    }
    if (t.charCodeAt(0) !== 60 || t.startsWith('<!--')) {
      parts.push(t);
      continue;
    }
    const m = TAG_NAME_RE.exec(t);
    const name = m ? m[1].toLowerCase() : undefined;
    const closing = t.charCodeAt(1) === 47; // '/'
    const block = BLOCK.has(name);
    if (closing && block) depth = Math.max(0, depth - 1);
    const prev = tokens[k - 1];
    const prevIsTag = prev && prev.charCodeAt(0) === 60 && !prev.startsWith('<!--');
    if (block && (k === 0 || prevIsTag || /^\s*$/.test(prev)) && parts.length) {
      // Trim trailing horizontal spaces/tabs only on the tail chunks (O(1) amortized instead of O(N^2)).
      while (parts.length) {
        const tail = parts[parts.length - 1];
        let end = tail.length;
        while (end > 0 && (tail.charCodeAt(end - 1) === 32 || tail.charCodeAt(end - 1) === 9)) end--;
        if (end === 0) {
          parts.pop();
        } else {
          if (end < tail.length) parts[parts.length - 1] = tail.slice(0, end);
          break;
        }
      }
      if (parts.length) {
        const tail = parts[parts.length - 1];
        if (tail.charCodeAt(tail.length - 1) !== 10) parts.push('\n');
        const indent = INDENTS[Math.min(depth, 12)];
        if (indent) parts.push(indent);
      }
    }
    parts.push(t);
    if (!closing && block && !t.endsWith('/>')) depth++;
    if (!closing && (name === 'pre' || name === 'script' || name === 'style' || name === 'textarea')) raw = name;
  }
  return parts.join('').trim() + '\n';
}
