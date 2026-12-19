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

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

/** Turns a tool result into MCP content blocks. */
export function toContent(result) {
  if (typeof result === 'string') return [{ type: 'text', text: result }];
  const content = [{ type: 'text', text: result.text }];
  for (const file of result.images || []) content.push({ type: 'image', data: fs.readFileSync(file).toString('base64'), mimeType: MIME[file.slice(file.lastIndexOf('.')).toLowerCase()] || 'image/png' });
  return content;
}
