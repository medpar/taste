import fs from 'node:fs';
import { FILES } from './tools/files.js';
import { READ } from './tools/read.js';
import { REVIEW } from './tools/review.js';
import { WRITE } from './tools/write.js';

/**
 * The MCP tools: Paper's tool set, mapped onto files (docs/FORMAT.md), plus
 * what only Taste has: the review loop, live screens, forks and token lint.
 * The CLI runs the same list with `taste tool <name> '<json>'`.
 */
export const TOOLS = [...READ, ...WRITE, ...FILES, ...REVIEW];
export const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
export const READ_ONLY = new Set([...READ.map((t) => t.name), 'taste_status', 'taste_guide', 'taste_comments', 'taste_changes', 'taste_refs', 'taste_selection', 'taste_tokens_lint', 'taste_component_read']);

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

/** Turns a tool result into MCP content blocks. */
export async function toContent(result) {
  if (typeof result === 'string') return [{ type: 'text', text: result }];
  const content = [{ type: 'text', text: result.text }];
  const imgs = result.images || [];
  if (imgs.length) {
    const bufs = await Promise.all(imgs.map((file) => fs.promises.readFile(file)));
    for (let i = 0; i < imgs.length; i++) {
      const file = imgs[i];
      content.push({ type: 'image', data: bufs[i].toString('base64'), mimeType: MIME[file.slice(file.lastIndexOf('.')).toLowerCase()] || 'image/png' });
    }
  }
  return content;
}
