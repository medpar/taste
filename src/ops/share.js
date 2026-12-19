import { links } from '../core/relay.js';
import { readCloud, readShare } from '../core/share.js';
import { TasteError } from '../core/util.js';
import { running } from '../server/daemon.js';
import { call } from './remote.js';

const STATUS = {
  live: 'live: changes go both ways as they happen',
  syncing: 'syncing',
  offline: 'offline: changes wait here and go when the relay answers',
  off: 'not shared',
};

/**
 * A project's sharing: its status and its two links. Starting, stopping and
 * new links go through the open canvas, which keeps the shared copy in step.
 */
export async function share(project, { start, stop, renew, name } = {}) {
  const url = await running(project.root);
  let info;
  if (start || stop || renew) {
    if (!url) throw new TasteError('Open the canvas first (taste open): it keeps the shared copy in step while it is open.');
    if (start) info = await call(url, 'POST', '/api/share', { ...readCloud(), ...(name ? { name } : {}) });
    else if (stop) info = await call(url, 'DELETE', '/api/share');
    else info = await call(url, 'PATCH', '/api/share', { renew: renew === true || renew === 'both' ? ['comment', 'edit'] : [renew] });
  } else if (url) info = await call(url, 'GET', '/api/share');
  else {
    const s = readShare(project.repo);
    info = { shared: !!s, status: s ? 'paused' : 'off', links: s ? links(s) : null };
  }
  if (!info.shared) return stop ? 'Stopped sharing. Both links are off; the project is as it was on this computer.' : 'Not shared. Run taste share --start, or use Share in the canvas.';
  const lines = [`status   ${info.status === 'paused' ? 'paused: open the canvas to bring both copies up to date' : STATUS[info.status] || info.status}`];
  if (info.error) lines.push(`error    ${info.error}`);
  lines.push(`comment  ${info.links.comment}`, `edit     ${info.links.edit}`);
  return lines.join('\n');
}
