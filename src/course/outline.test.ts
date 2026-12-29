import { describe, expect, it } from 'vitest';
import { centroid, dist } from './geo';
import { crossesItself, findOutline } from './outline';

const SIZE = 200;
const M = 0.45;

/** A picture with grain, whose colour at each metre east and south of its middle comes from `paint`. */
function picture(paint: (x: number, y: number) => [number, number, number]) {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      const grain = ((c * 7919 + r * 104729) % 13) - 6;
      rgba.set([...paint((c - 100) * M, (r - 100) * M).map((v) => v + grain), 255], (r * SIZE + c) * 4);
    }
  return { size: SIZE, rgba, metresPerPx: M };
}
const GREEN: [number, number, number] = [110, 150, 100];
const COLLAR: [number, number, number] = [80, 120, 78];
const SAND: [number, number, number] = [215, 200, 170];
const oval = (x: number, y: number, wide: number, tall: number) => (x / wide) ** 2 + (y / tall) ** 2 <= 1;

describe('findOutline', () => {
  it('finds the edge of a green to within a yard, wherever on it he tapped', () => {
    for (const [dx, dy] of [[0, 0], [7, 0], [-5, 6]] as const) {
      const ring = findOutline(picture((x, y) => (oval(x + dx, y + dy, 13, 10) ? GREEN : oval(x + dx, y + dy, 22, 18) ? COLLAR : [95, 112, 70])), 'green')!;
      const metres = ring.map((p) => ({ x: (p.x - 100) * M + dx, y: (p.y - 100) * M + dy }));
      const c = centroid([...metres, metres[0]!]);
      expect(dist(c, { x: 0, y: 0 })).toBeLessThan(0.9);
      expect(Math.abs(Math.max(...metres.map((p) => p.x)) - 13)).toBeLessThan(0.9);
      expect(Math.abs(Math.min(...metres.map((p) => p.y)) + 10)).toBeLessThan(0.9);
    }
  });

  it('leaves out the mown path that runs onto a green', () => {
    const ring = findOutline(picture((x, y) => (oval(x, y, 12, 12) || (Math.abs(x) < 1.5 && y > 0 && y < 30) ? GREEN : COLLAR)), 'green')!;
    expect(Math.max(...ring.map((p) => (p.y - 100) * M))).toBeLessThan(14);
  });

  it('gives nothing when he tapped a fairway, a wood or a bunker', () => {
    expect(findOutline(picture((x) => (Math.abs(x) < 16 ? GREEN : COLLAR)), 'green')).toBeNull();
    expect(findOutline(picture(() => COLLAR), 'green')).toBeNull();
    expect(findOutline(picture((x, y) => (oval(x, y, 5, 4) ? SAND : COLLAR)), 'green')).toBeNull();
  });

  it('finds a bunker', () => {
    const ring = findOutline(picture((x, y) => (oval(x, y, 6, 3.5) ? SAND : COLLAR)), 'bunker')!;
    expect(Math.abs(Math.max(...ring.map((p) => (p.x - 100) * M)) - 6)).toBeLessThan(0.9);
  });
});

it('knows an outline that crosses itself', () => {
  const [a, b, c, d] = [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }, { x: 0, y: 9 }] as const;
  expect(crossesItself([a, b, c, d])).toBe(false);
  expect(crossesItself([a, c, b, d])).toBe(true);
});
