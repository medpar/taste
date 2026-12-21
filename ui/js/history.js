import { load } from './api.js';
import { toast } from './dom.js';
import { emit } from './store.js';

/**
 * Undo and redo. Every change made on the canvas is a file change on the
 * server, so an entry is a pair of functions that call the API: one puts the
 * files back, the other makes the change again.
 */
const past = [];
const future = [];
const LIMIT = 100;
let running = false;

/** Records a change that has been made. `{label, undo, redo}`, both async. */
export function record(entry) {
  past.push(entry);
  if (past.length > LIMIT) past.shift();
  future.length = 0;
  emit('history');
}

async function step(from, to, dir) {
  if (running) return;
  const entry = from.pop();
  if (!entry) return toast(dir === 'undo' ? 'Nothing to undo' : 'Nothing to redo');
  running = true;
  try {
    await entry[dir]();
    to.push(entry);
    toast(entry.said?.[dir] || `${dir === 'undo' ? 'Undid' : 'Redid'} ${entry.label}`);
  } catch (e) {
    toast(`Could not ${dir} ${entry.label}: ${e.message}`, { error: true });
  } finally {
    running = false;
    emit('history');
    await load().catch(() => {});
  }
}

export const undo = () => step(past, future, 'undo');
export const redo = () => step(future, past, 'redo');
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;
