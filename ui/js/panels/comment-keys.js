import { S, comment } from '../store.js';
import { askedAt, focusComment, ordered, patch } from '../threads.js';
import { openCompare } from '../canvas/compare.js';
import { focusReply } from '../canvas/thread.js';

/**
 * Keys for going through comments outside a review: with a comment open, or
 * the focus in the Comments tab, the arrows (or J and K) step through the
 * list as it is filtered, and single keys act on the open one.
 */

let listed = []; // ids in the order the Comments tab shows them

/** The Comments tab tells this module what it lists. */
export const setListed = (ids) => (listed = ids);

const list = () => (listed.length ? listed : ordered(S.comments.filter((c) => c.status === S.filter)).map((c) => c.id));

function step(by) {
  const ids = list();
  if (!ids.length) return;
  const at = ids.indexOf(S.comment);
  const i = at < 0 ? (by > 0 ? 0 : ids.length - 1) : Math.max(0, Math.min(ids.length - 1, at + by));
  const c = comment(ids[i]);
  if (c && c.id !== S.comment) focusComment(c);
}

/** Closes the open comment and goes on to the next one in the list. */
async function closeAndNext(c) {
  const ids = list();
  const i = ids.indexOf(c.id);
  const next = ids[i + 1] ?? ids[i - 1];
  await patch([c.id], { status: 'closed' });
  const n = next && comment(next);
  if (n) focusComment(n);
}

/** Returns true when the key was used. */
export function commentKey(e) {
  if (S.review || S.element || S.panel !== 'comments' || e.metaKey || e.ctrlKey || e.altKey) return false;
  const inList = !!document.activeElement?.closest?.('#right');
  if (!S.comment && !inList) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const c = comment(S.comment);
  if (k === 'ArrowDown' || (k === 'j' && !e.shiftKey)) step(1);
  else if (k === 'ArrowUp' || (k === 'k' && !e.shiftKey)) step(-1);
  else if (k === 'Home') step(-Infinity);
  else if (k === 'End') step(Infinity);
  else if (k === '/') document.querySelector('#right input[type="search"]')?.focus();
  else if (!c || e.shiftKey) return false;
  else if (k === 'e' && c.status !== 'closed') closeAndNext(c);
  else if (k === 'Enter') focusReply(false);
  else if (k === 'r') focusReply(c.status !== 'open');
  else if (k === 'b' && c.status === 'addressed') openCompare(c.item, { since: askedAt(c) });
  else return false;
  return true;
}
