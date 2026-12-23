import { Buffer } from 'node:buffer';

/** A request's body, read only up to `max` bytes whatever its headers say: a bigger one is refused before it fills the room's memory. */
export async function bodyOf(request, max) {
  const big = () => Object.assign(new Error(`That is too big: ${Math.round(max / (1 << 20))} MB at most.`), { status: 413 });
  if (+request.headers.get('content-length') > max) throw big();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw big();
    }
    parts.push(value);
  }
}
