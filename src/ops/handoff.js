import { imageFiles } from '../core/attachments.js';
import { REPLY_STYLE, digest, listComments } from '../core/comments.js';
import { sendToAgent, waitForHandoff } from '../core/handoff.js';
import { listens, rests, takes } from '../core/sessions.js';
import { TasteError } from '../core/util.js';
import { readBrief } from '../core/briefs.js';
import { working } from './edit.js';

const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** What an agent reads when comments arrive: the person's notes, the briefs of their pages, the comments, then what to do. */
function report(project, h, { mcp }) {
  const all = listComments(project, { status: 'all' });
  const sent = all.filter((c) => h.ids.includes(c.id) && c.status === 'open');
  const lines = [`${sent.length ? `${sent.length} comment${sent.length > 1 ? 's' : ''}` : 'A note'} from the canvas, sent at ${time(h.at)}.`];
  for (const n of h.notes) lines.push('', `Note: ${n}`);
  for (const page of new Set(sent.map((c) => c.item.split('/')[0]))) {
    const text = readBrief(project, page);
    if (text) lines.push('', `Brief of the ${page} page (taste/pages/${page}/brief.md):`, ...text.split('\n').map((l) => `  ${l}`));
  }
  // The digest ends with its own reminder; the one below says the same and how to keep listening.
  if (sent.length) lines.push('', digest(project, sent, { all }).replace(/\n\nAfter a change:[^\n]*$/, ''));
  lines.push('', mcp ? 'Make the changes, check each with taste_screenshot, mark it with taste_comment_update (action "address"), then call taste_wait again for the next ones.' : 'Make the changes, check each with `taste shot`, mark it with `taste address <id> "- what changed"`, then run `taste wait` again for the next ones.', REPLY_STYLE);
  // Through the MCP, pasted screenshots come along as images.
  const images = mcp ? imageFiles(project, sent) : [];
  return images.length ? { text: lines.join('\n'), images } : lines.join('\n');
}

/** `taste wait`: listens for the person to press Send on the canvas, prints what they sent, and exits. */
export async function wait(project, { timeout = 0, mcp = false, signal } = {}) {
  // Waiting again means the last round is done, also when the agent did not say so.
  const was = listens(project);
  if (was.length) working(project, was, false);
  const h = await waitForHandoff(project, { timeout: Number(timeout) || 0, via: mcp ? 'mcp' : 'cli', signal });
  if (h) takes(project, h);
  else rests(project);
  if (signal?.aborted) return 'Stopped listening.';
  if (!h) return `Nothing was sent in ${timeout >= 60 ? `${Math.round(timeout / 60)} min` : `${timeout} s`}. ${mcp ? 'Call taste_wait' : 'Run `taste wait`'} again to keep listening.`;
  return report(project, h, { mcp });
}

/** `taste send`: what the Send button does, from the terminal. */
export function send(project, { ids, note } = {}) {
  const r = sendToAgent(project, { ids, note });
  if (!r) throw new TasteError('No open comments to send. Add --note "..." to send only a note.');
  return `Sent ${r.ids.length} comment${r.ids.length === 1 ? '' : 's'} to the agent that waits with \`taste wait\`.`;
}
