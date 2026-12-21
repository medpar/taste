import { attachments } from './attach.js';
import { mentions } from './mention.js';

/** What a box keeps when it is drawn again (a thread card redraws as replies arrive): its files and mentions. */
export const keep = () => ({ files: attachments(), mentions: { refs: [], pending: [] } });

/**
 * What every comment box shares: pasted and dropped files, and @mentions.
 * Call it before adding the box's own keydown listener, so the mention list
 * gets Enter and Escape first.
 */
export function composer(text, { screen = () => null, onChange, kept } = {}) {
  const files = kept?.files || attachments({ onChange });
  const refs = mentions(text, { screen, kept: kept?.mentions });
  files.listen(text);
  return {
    tray: files.tray,
    button: files.button,
    /** Files dropped anywhere on `el` attach too. */
    listen: files.listen,
    /** Adds files from elsewhere, such as a picture of the canvas. */
    add: files.add,
    get hasFiles() {
      return files.count > 0;
    },
    /** `{body, files, refs}` once every file has uploaded; files and refs only when there are some. */
    async value() {
      const body = text.value.trim();
      const [f, r] = await Promise.all([files.files(), refs.refs(body)]);
      return { body, ...(f.length ? { files: f } : {}), ...(r.length ? { refs: r } : {}) };
    },
    reset() {
      files.reset();
      refs.reset();
    },
    close: refs.close,
  };
}
