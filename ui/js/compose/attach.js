import { attachFile } from '../api.js';
import { h, toast } from '../dom.js';
import { icon } from '../icons.js';

/**
 * Files on a comment before it is sent: pasted into its box, dropped on it,
 * or picked with the clip button. Each uploads at once and shows in a small
 * tray under the box, where it can be taken off again.
 */

const MAX = 25 << 20;
export const isImage = (f) => /^image\//.test(f.type || '');
export const fileUrl = (f) => `/attachment/${encodeURIComponent(f.path.split('/').pop())}`;

export function attachments({ onChange = () => {} } = {}) {
  const items = []; // {file?, record?, url?, el, ready}
  const tray = h('div.cx-tray', { hidden: true });
  const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => (add([...picker.files]), (picker.value = '')) });

  const render = () => {
    tray.hidden = !items.length;
    tray.replaceChildren(...items.map((x) => x.el));
    onChange();
  };

  const chip = (x) => {
    const name = x.file?.name || x.record?.name || 'File';
    const thumb = x.url ? h('img', { src: x.url, alt: '' }) : h('span.cx-ext', {}, (name.split('.').pop() || 'file').slice(0, 4));
    const remove = h('button.cx-remove', { type: 'button', title: `Remove ${name}`, 'aria-label': `Remove ${name}`, onclick: () => take(x) }, icon('close', 12));
    return h('div.cx-file', { class: x.url ? 'is-image' : '', title: name }, thumb, x.url ? null : h('span.cx-name', {}, name), remove);
  };

  function take(x) {
    const i = items.indexOf(x);
    if (i < 0) return;
    items.splice(i, 1);
    if (x.url?.startsWith('blob:')) URL.revokeObjectURL(x.url);
    render();
  }

  function add(files) {
    for (const file of files) {
      if (!file.size) continue;
      if (file.size > MAX) {
        toast(`${file.name || 'That file'} is over 25 MB.`, { error: true });
        continue;
      }
      const x = { file, url: isImage(file) ? URL.createObjectURL(file) : null };
      x.el = chip(x);
      x.el.classList.add('is-loading');
      x.ready = attachFile(file).then(
        (record) => ((x.record = record), x.el.classList.remove('is-loading')),
        (e) => (toast(e.message, { error: true }), take(x)),
      );
      items.push(x);
    }
    render();
  }

  /** Paste and drop on `el` (the box, or the whole composer) attach files; text pastes as usual. */
  function listen(el) {
    el.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      add(files);
    });
    el.addEventListener('dragover', (e) => {
      if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('is-dropping');
    });
    el.addEventListener('dragleave', () => el.classList.remove('is-dropping'));
    el.addEventListener('drop', (e) => {
      el.classList.remove('is-dropping');
      const files = [...(e.dataTransfer?.files || [])];
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      add(files);
    });
  }

  /** The clip button, with its hidden file picker beside it (not inside: the picker's click would reach the button again). */
  const button = () => [h('button.icon-btn.cx-clip', { type: 'button', title: 'Attach a file, or paste one  ⌘V', 'aria-label': 'Attach a file', onclick: () => picker.click() }, icon('clip')), picker];

  return {
    tray,
    button,
    listen,
    add,
    /** The records of every file, once each has uploaded. */
    async files() {
      await Promise.all(items.map((x) => x.ready));
      return items.filter((x) => x.record).map((x) => x.record);
    },
    get count() {
      return items.length;
    },
    reset() {
      for (const x of items.splice(0)) if (x.url?.startsWith('blob:')) URL.revokeObjectURL(x.url);
      render();
    },
  };
}
