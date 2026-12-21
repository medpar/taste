/** One animation loop for the whole page. It runs only while something subscribes, and never in a hidden tab. */
type Tick = (now: number) => void;
const ticks = new Set<Tick>();
let frame = 0;

function run(now: number) {
  frame = ticks.size ? requestAnimationFrame(run) : 0;
  for (const tick of ticks) tick(now);
}

/** Calls `tick` every frame until the returned function is called. */
export function onFrame(tick: Tick): () => void {
  ticks.add(tick);
  if (!frame) frame = requestAnimationFrame(run);
  return () => {
    ticks.delete(tick);
  };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
/** Slow at both ends. */
export const smooth = (t: number) => t * t * (3 - 2 * t);
