// Edge-touch overlay data: the runs of opaque pixels on each image edge.
import type { Img } from './pixels.js';

/** An opaque pixel has alpha at or above this. Same value as `opaqueAlpha` in packages/parts/src/rules.ts. */
export const OPAQUE_ALPHA = 128;

export interface EdgeTouch { edges: string[]; pixels: number; segments: { edge: string; a: number; b: number }[] }

/** Finds the image edges that opaque pixels touch. Returns undefined when none does. `pixels` counts opaque pixels on the border once each. */
export function measureEdges(img: Img): EdgeTouch | undefined {
  const { width: w, height: h, data } = img;
  const op = (x: number, y: number) => data[(y * w + x) * 4 + 3] >= OPAQUE_ALPHA;
  const edges: string[] = [];
  const segments: EdgeTouch['segments'] = [];
  const runs = (name: string, n: number, at: (i: number) => [number, number]) => {
    let start = -1, any = false;
    for (let i = 0; i <= n; i++) {
      const on = i < n && op(...at(i));
      if (on && start < 0) start = i;
      if (!on && start >= 0) { segments.push({ edge: name, a: start, b: i - 1 }); start = -1; any = true; }
    }
    if (any) edges.push(name);
  };
  runs('top', w, (i) => [i, 0]);
  runs('bottom', w, (i) => [i, h - 1]);
  runs('left', h, (i) => [0, i]);
  runs('right', h, (i) => [w - 1, i]);
  let pixels = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && op(x, y)) pixels++;
  }
  return edges.length ? { edges, pixels, segments } : undefined;
}
