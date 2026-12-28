import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { isUsable } from '../storage/validate';
import { downloadHeights, heightAt } from './elevation';
import type { LoadTile } from './elevation';

const BOX = { south: 30, west: -40, north: 30.01, east: -39.99 };
const WORLD = 256 * 2 ** 14;

/** Map squares for a made-up hillside whose height depends only on the pixel. */
const hillside = (metres: (px: number, py: number) => number): LoadTile => async (x, y) => {
  const bytes = new Uint8Array(256 * 256 * 4);
  for (let r = 0; r < 256; r++)
    for (let c = 0; c < 256; c++) {
      const v = Math.round((metres(x * 256 + c, y * 256 + r) + 32768) * 256);
      bytes.set([v >> 16, (v >> 8) & 255, v & 255, 255], (r * 256 + c) * 4);
    }
  return bytes;
};
// Rises to the east: one metre for every 0.001 degrees from 40 W, starting at 100 m.
const risesEast = hillside((px) => 100 + (((px + 0.5) / WORLD) * 360 - 180 + 40) * 1000);

it('saves heights that read back correctly anywhere on the course', async () => {
  const saved = JSON.parse(JSON.stringify(await downloadHeights('way/1', BOX, risesEast)));
  for (const [lon, metres] of [[-40, 100], [-39.995, 105], [-39.9912, 108.8], [-39.99, 110]] as const)
    for (const lat of [30, 30.0043, 30.01]) expect(Math.abs(heightAt(saved, { lat, lon })! - metres)).toBeLessThan(0.15);
  expect(JSON.stringify(saved).length).toBeLessThan(100_000);
  expect(isUsable('elevation', 'way/1', saved)).toBe(true);
  expect(isUsable('elevation', 'way/1', { ...saved, heights: undefined })).toBe(false);
});

it('puts north at the top', async () => {
  const saved = await downloadHeights('way/1', BOX, hillside((_px, py) => py * -0.1 + 180_000));
  expect(heightAt(saved, { lat: 30.01, lon: -40 })!).toBeGreaterThan(heightAt(saved, { lat: 30, lon: -40 })! + 5);
});

it('has no height outside the saved area', async () => {
  const saved = await downloadHeights('way/1', BOX, risesEast);
  expect(heightAt(saved, { lat: 30.05, lon: -39.995 })).toBeNull();
  expect(heightAt(saved, { lat: 30.005, lon: -40.05 })).toBeNull();
});

it('saves nothing when part of the map is missing or has no data', async () => {
  await expect(downloadHeights('way/1', BOX, async () => Promise.reject(new Error('HTTP 404')))).rejects.toThrow();
  await expect(downloadHeights('way/1', BOX, async () => new Uint8Array(256 * 256 * 4))).rejects.toThrow();
});
