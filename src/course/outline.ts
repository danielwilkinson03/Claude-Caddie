// Finds the edge of a green, a bunker or a pond in an aerial photo, starting from where he tapped.
// It only looks at colours, so it can be wrong: the edge it finds is always drawn on the photo for him to check, and
// it gives nothing rather than a shape that couldn't be what he tapped. No screen code here, so it can be tested alone.

import { centroid, dist } from './geo';
import type { XY } from './geo';

export type Traceable = 'green' | 'bunker' | 'water';

/** A square cut out of the photo, with the tap in its middle. */
export interface Patch {
  /** Pixels along each side. */
  size: number;
  /** Red, green, blue and see-through for each pixel, row by row. */
  rgba: ArrayLike<number>;
  metresPerPx: number;
}

/** What each thing can measure. Areas are in square metres. */
const LIMITS: Record<Traceable, { min: number; max: number; round: number; edge: number }> = {
  green: { min: 150, max: 1500, round: 0.5, edge: 3 },
  bunker: { min: 12, max: 1200, round: 0.2, edge: 6 },
  water: { min: 60, max: 60_000, round: 0.05, edge: 5 },
};
/** How much ground to cut out for each, from side to side. */
export const PATCH_M: Record<Traceable, number> = { green: 90, bunker: 70, water: 300 };

/** Colour differences to try, from a very even surface to a patchy one. */
const STEPS = Array.from({ length: 22 }, (_, i) => 3 + i * 1.25);
const POINTS = 28;

/** Averages each pixel with those around it, which takes out mowing stripes and grain. */
function blur(from: Float32Array, size: number, reach: number): Float32Array {
  const pass = (src: Float32Array, step: number, line: number) => {
    const out = new Float32Array(src.length);
    for (let l = 0; l < size; l++) {
      const at = (i: number) => src[l * line + Math.min(size - 1, Math.max(0, i)) * step]!;
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += at(i);
      for (let i = 0; i < size; i++) {
        out[l * line + i * step] = sum / (2 * reach + 1);
        sum += at(i + reach + 1) - at(i - reach);
      }
    }
    return out;
  };
  return pass(pass(from, 1, size), size, 1);
}

/** The connected area around the middle where `far` is at most `limit`, or null when it runs off the picture. */
function areaAround(far: Float32Array, size: number, limit: number, start: number, most: number): Uint8Array | null {
  const inside = new Uint8Array(size * size);
  const todo = [start];
  inside[start] = 1;
  let count = 0;
  while (todo.length) {
    const i = todo.pop()!;
    const [x, y] = [i % size, Math.floor(i / size)];
    if (x === 0 || y === 0 || x === size - 1 || y === size - 1 || ++count > most) return null;
    for (const next of [i - 1, i + 1, i - size, i + size])
      if (!inside[next] && far[next]! <= limit) {
        inside[next] = 1;
        todo.push(next);
      }
  }
  return inside;
}

/** Keeps only what is at least `reach` pixels from the edge, or with `grow` adds that much. */
function resize(area: Uint8Array, size: number, reach: number, grow: boolean): Uint8Array {
  const share = blur(Float32Array.from(area), size, reach);
  // One pixel of the other kind in the window is enough.
  const one = 0.5 / (2 * reach + 1) ** 2;
  return Uint8Array.from(share, (v) => Number(grow ? v > one : v > 1 - one));
}

/** The outer edge of the area holding `start`, walked clockwise pixel by pixel. */
function edgeOf(area: Uint8Array, size: number, start: number): XY[] {
  let i = start;
  while (area[i - 1]) i--;
  const first = { x: i % size, y: Math.floor(i / size) };
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && !!area[y * size + x];
  const around = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]] as const;
  const out: XY[] = [];
  let at = first;
  let from = 0;
  do {
    out.push(at);
    let turn = 0;
    while (turn < 8 && !has(at.x + around[(from + turn) % 8]![0], at.y + around[(from + turn) % 8]![1])) turn++;
    if (turn === 8) break;
    const way = (from + turn) % 8;
    at = { x: at.x + around[way]![0], y: at.y + around[way]![1] };
    from = (way + 6) % 8;
  } while ((at.x !== first.x || at.y !== first.y) && out.length < size * size);
  return out;
}

const areaOf = (ring: XY[]) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length]!.y - ring[(i + 1) % ring.length]!.x * p.y, 0)) / 2;
const around = (ring: XY[]) => ring.reduce((sum, p, i) => sum + dist(p, ring[(i + 1) % ring.length]!), 0);

/** The same outline with a set number of points, evenly spread and smoothed. */
function tidy(edge: XY[], points: number): XY[] {
  const reach = Math.max(1, Math.round(edge.length / points / 2));
  return Array.from({ length: points }, (_, k) => {
    const middle = Math.round((k * edge.length) / points);
    let [x, y] = [0, 0];
    for (let j = -reach; j <= reach; j++) {
      const p = edge[(middle + j + edge.length) % edge.length]!;
      x += p.x;
      y += p.y;
    }
    return { x: x / (2 * reach + 1), y: y / (2 * reach + 1) };
  });
}

/** The outline around the middle of the patch, in pixels, not closed. Null when nothing there looks like one. */
export function findOutline({ size, rgba, metresPerPx }: Patch, kind: Traceable): XY[] | null {
  const limits = LIMITS[kind];
  const reach = Math.max(1, Math.round(0.6 / metresPerPx));
  const bands = [0, 1, 2].map((band) => blur(Float32Array.from({ length: size * size }, (_, i) => rgba[i * 4 + band]!), size, reach));
  const middle = Math.floor(size / 2);
  const start = middle * size + middle;
  // The colour of the ground he tapped: the middle value close by, so a flag or a shadow doesn't count.
  const near = Math.max(1, Math.round((kind === 'bunker' ? 1 : 2.5) / metresPerPx));
  const usual = bands.map((band) => {
    const values: number[] = [];
    for (let y = -near; y <= near; y++) for (let x = -near; x <= near; x++) values.push(band[start + y * size + x]!);
    return values.sort((a, b) => a - b)[values.length >> 1]!;
  });
  const far = Float32Array.from({ length: size * size }, (_, i) => Math.hypot(...bands.map((band, b) => band[i]! - usual[b]!)));
  far[start] = 0;

  let best: { ring: XY[]; score: number } | null = null;
  const perPx = metresPerPx ** 2;
  for (const step of STEPS) {
    const flood = areaAround(far, size, step, start, (limits.max * 1.6) / perPx);
    if (!flood) break;
    // Cuts off thin arms, such as the mown path onto a green.
    const thin = kind === 'green' ? Math.round(2 / metresPerPx) : 1;
    const kept = resize(resize(resize(flood, size, 2, true), size, 2, false), size, thin, false);
    if (!kept[start]) continue;
    const edge = edgeOf(kept, size, start);
    if (edge.length < POINTS) continue;
    const core = tidy(edge, POINTS);
    // Puts back what cutting the arms took off all round.
    const c = centroid(core);
    const ring = core.map((p) => {
      const d = dist(p, c) || 1;
      return { x: p.x + ((p.x - c.x) / d) * (thin + 0.5), y: p.y + ((p.y - c.y) / d) * (thin + 0.5) };
    });
    const area = areaOf(ring) * perPx;
    if (area < limits.min || area > limits.max) continue;
    if ((4 * Math.PI * areaOf(ring)) / around(ring) ** 2 < limits.round) continue;
    // A real edge has a clear change of colour across it, all the way round.
    const across = Math.max(2, Math.round(1.2 / metresPerPx));
    const at = (p: XY) => {
      const [x, y] = [Math.round(p.x), Math.round(p.y)].map((v) => Math.min(size - 1, Math.max(0, v))) as [number, number];
      return y * size + x;
    };
    const jumps = ring.map((p) => {
      const d = dist(p, c) || 1;
      const out = { x: ((p.x - c.x) / d) * across, y: ((p.y - c.y) / d) * across };
      return Math.max(0, far[at({ x: p.x + out.x, y: p.y + out.y })]! - far[at({ x: p.x - out.x, y: p.y - out.y })]!);
    }).sort((a, b) => a - b);
    // The weaker parts of the edge decide.
    const score = jumps[Math.floor(jumps.length * 0.3)]!;
    if (score >= limits.edge && (!best || score > best.score)) best = { ring, score };
  }
  return best?.ring ?? null;
}

/** Outlines he drew by hand: true when the edge crosses itself, which would make its middle wrong. */
export function crossesItself(ring: XY[]): boolean {
  const n = ring.length;
  const side = (a: XY, b: XY, p: XY) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [ring[i]!, ring[(i + 1) % n]!, ring[j]!, ring[(j + 1) % n]!];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
    }
  return false;
}
