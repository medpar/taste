import { h } from '../dom.js';
import { S, emit, item, setPage, select } from '../store.js';
import { reveal, revealNode } from '../canvas/view.js';
import { fileUrl, isImage } from './attach.js';

/** How the files and @mentions of a message read in a thread. */

const size = (n) => (!Number.isFinite(n) ? '' : n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

/** The files of a message: images as thumbnails, the rest by name. Each opens in a new tab. */
export function files(list = []) {
  if (!list.length) return null;
  return h(
    'div.th-files',
    {},
    list.map((f) =>
      isImage(f)
        ? h('a.th-file.is-image', { href: fileUrl(f), target: '_blank', rel: 'noopener', title: f.name }, h('img', { src: fileUrl(f), alt: f.name, loading: 'lazy', decoding: 'async' }))
        : h('a.th-file', { href: fileUrl(f), target: '_blank', rel: 'noopener', title: f.name }, h('span.th-file-name', {}, f.name), h('span.th-file-size', {}, size(f.size))),
    ),
  );
}

const WHAT = { screen: 'Screen', reference: 'Reference', page: 'Page', element: 'Element', component: 'Component', token: 'Token', canvas: 'Another design' };

/** Shows what a mention points at, where the canvas can. */
function go(r) {
  if (r.kind === 'page') return S.pages.some((p) => p.slug === r.id) && setPage(r.id);
  const id = r.kind === 'element' ? r.item : r.id;
  if ((r.kind === 'screen' || r.kind === 'reference' || r.kind === 'element') && item(id)) {
    const it = item(id);
    if (it.page !== S.page) setPage(it.page);
    select([id]);
    return r.kind === 'element' && r.anchor?.selector ? revealNode(id, r.anchor.selector) : reveal([id], { force: true });
  }
  // Components and tokens open their tab of the left panel.
  if (r.kind === 'component' || r.kind === 'token') {
    S.side = r.kind === 'token' ? 'tokens' : 'components';
    emit('side');
  }
}

const chip = (r) => {
  const can = r.kind !== 'canvas';
  return h(can ? 'button.mention' : 'span.mention', { type: can ? 'button' : null, title: `${WHAT[r.kind]}${r.kind === 'canvas' ? `: ${r.id}` : ''}`, onclick: can ? (e) => (e.stopPropagation(), go(r)) : null }, `@${r.label}`);
};

/** Turns each `@Label` of `refs` inside `el`'s text into a chip. */
export function linkMentions(el, refs = []) {
  if (!refs.length) return el;
  const byLabel = new Map(refs.map((r) => [r.label, r]));
  const labels = [...byLabel.keys()].sort((a, b) => b.length - a.length).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`@(${labels.join('|')})`, 'g');
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const t = node.nodeValue;
    re.lastIndex = 0;
    if (!re.test(t)) continue;
    re.lastIndex = 0;
    const out = [];
    let last = 0;
    for (const m of t.matchAll(re)) {
      out.push(t.slice(last, m.index), chip(byLabel.get(m[1])));
      last = m.index + m[0].length;
    }
    out.push(t.slice(last));
    node.replaceWith(...out.filter((x) => x !== ''));
  }
  return el;
}
