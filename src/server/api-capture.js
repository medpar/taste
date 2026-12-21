import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TasteError } from '../core/util.js';
import { readBody } from './respond.js';

/** Pictures the canvas made itself, saved beside the exports. */

const two = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} at ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;

export const captureRoutes = {
  'POST /api/capture': async (ctx, req, url) => {
    const data = await readBody(req);
    if (data.readUInt32BE?.(0) !== 0x89504e47) throw new TasteError('That is not a PNG.');
    const name = (url.searchParams.get('name') || 'Capture').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').slice(0, 80).trim() || 'Capture';
    const dir = path.join(os.homedir(), 'Downloads', 'Taste');
    fs.mkdirSync(dir, { recursive: true });
    const base = `${name} ${stamp()}`;
    let file = path.join(dir, `${base}.png`);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} ${n}.png`);
    fs.writeFileSync(file, data);
    return { file };
  },
};
