// Ground heights for a course, saved on the phone so that hills count without signal.
// They come from the open "Terrain Tiles" pictures on AWS (in the US, the US Geological Survey's 10 metre map), where
// each pixel's colour is a height. Only the map squares a course sits on are asked for.

import { useEffect } from 'react';
import { coursesIn } from '../course/saved';
import type { SavedCourse } from '../course/download';
import { store } from '../storage/store';
import type { LatLon } from '../types';

const COLLECTION = 'elevation';
const ZOOM = 14;
const TILE = 256;
const WORLD = TILE * 2 ** ZOOM;
/** Room around the holes, for a ball or a golfer off to the side. */
const PAD_M = 150;
const SPACING_M = 12;
const MAX_POINTS = 60_000;
const MAX_TILES = 25;
const M_PER_DEGREE = 111_320;
const TIMEOUT_MS = 20_000;
const RETRY_MS = 2 * 60_000;

/** The saved form, one for each downloaded property. `format` only changes if this shape does, and then needs a migration. */
export interface SavedHeights {
  format: 1;
  /** Same id as the saved course. */
  id: string;
  south: number;
  west: number;
  stepLat: number;
  stepLon: number;
  cols: number;
  /** Tenths of a metre, west to east then south to north, each as the step from the one before. */
  heights: number[];
}

interface Box {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** The red, green, blue and alpha bytes of one map square. */
export type LoadTile = (x: number, y: number) => Promise<ArrayLike<number>>;

async function loadTile(x: number, y: number): Promise<ArrayLike<number>> {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${x}/${y}.png`;
  const reply = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!reply.ok) throw new Error(`HTTP ${reply.status}`);
  // The colours are numbers here, so the phone must not adjust them.
  const picture = await createImageBitmap(await reply.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const draw = canvas.getContext('2d', { willReadFrequently: true })!;
  draw.drawImage(picture, 0, 0);
  picture.close();
  return draw.getImageData(0, 0, TILE, TILE).data;
}

const pixelX = (lon: number) => ((lon + 180) / 360) * WORLD - 0.5;
const pixelY = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - 0.5;
};

/** Blends the four values around a point. `x` and `y` count columns and rows. */
function blend(x: number, y: number, at: (col: number, row: number) => number): number {
  const col = Math.floor(x);
  const row = Math.floor(y);
  const fx = x - col;
  const fy = y - row;
  const mix = (r: number) => (fx ? at(col, r) * (1 - fx) + at(col + 1, r) * fx : at(col, r));
  return fy ? mix(row) * (1 - fy) + mix(row + 1) * fy : mix(row);
}

export async function downloadHeights(id: string, holes: Box, load: LoadTile = loadTile): Promise<SavedHeights> {
  const perLon = M_PER_DEGREE * Math.cos((holes.south * Math.PI) / 180);
  const south = holes.south - PAD_M / M_PER_DEGREE;
  const west = holes.west - PAD_M / perLon;
  const tall = (holes.north - holes.south) * M_PER_DEGREE + 2 * PAD_M;
  const wide = (holes.east - holes.west) * perLon + 2 * PAD_M;
  const spacing = Math.max(SPACING_M, Math.sqrt((tall * wide) / MAX_POINTS));
  const stepLat = spacing / M_PER_DEGREE;
  const stepLon = spacing / perLon;
  const cols = Math.ceil(wide / spacing) + 1;
  const rows = Math.ceil(tall / spacing) + 1;

  const tileOf = (pixel: number) => Math.floor(pixel / TILE);
  const [left, right] = [tileOf(pixelX(west)), tileOf(pixelX(west + cols * stepLon) + 1)];
  const [top, bottom] = [tileOf(pixelY(south + rows * stepLat)), tileOf(pixelY(south) + 1)];
  if ((right - left + 1) * (bottom - top + 1) > MAX_TILES) throw new Error('Too large');
  const tiles = new Map<string, ArrayLike<number>>();
  const jobs: Promise<unknown>[] = [];
  for (let x = left; x <= right; x++)
    for (let y = top; y <= bottom; y++) jobs.push(load(x, y).then((t) => tiles.set(`${x}/${y}`, t)));
  await Promise.all(jobs);

  const metres = (px: number, py: number) => {
    const tile = tiles.get(`${tileOf(px)}/${tileOf(py)}`)!;
    const i = ((py - tileOf(py) * TILE) * TILE + (px - tileOf(px) * TILE)) * 4;
    const m = tile[i]! * 256 + tile[i + 1]! + tile[i + 2]! / 256 - 32768;
    if (!(m > -450 && m < 9000)) throw new Error('No height here');
    return m;
  };
  const heights: number[] = [];
  let last = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const h = Math.round(blend(pixelX(west + c * stepLon), pixelY(south + r * stepLat), metres) * 10);
      heights.push(h - last);
      last = h;
    }
  return { format: 1, id, south, west, stepLat, stepLon, cols, heights };
}

const opened = new WeakMap<SavedHeights, Float64Array>();

/** Metres above sea level, or null outside the saved area. */
export function heightAt(saved: SavedHeights, p: LatLon): number | null {
  let metres = opened.get(saved);
  if (!metres) {
    let h = 0;
    opened.set(saved, (metres = Float64Array.from(saved.heights, (step) => (h += step) / 10)));
  }
  const x = (p.lon - saved.west) / saved.stepLon;
  const y = (p.lat - saved.south) / saved.stepLat;
  if (!(x >= 0 && y >= 0 && x <= saved.cols - 1 && y <= metres.length / saved.cols - 1)) return null;
  const all = metres;
  return blend(x, y, (c, r) => all[r * saved.cols + c]!);
}

export const heightsFor = (propertyId: string) => store.get<string, SavedHeights>(COLLECTION, propertyId);

/** The area the holes cover. The whole map can be far bigger, because rivers and lakes run on. */
function holesBox(course: SavedCourse): Box | null {
  const points = coursesIn(course).flatMap((c) =>
    c.holes.flatMap((h) => [...(h.line ?? []), ...(h.green?.rings.flat() ?? [])]),
  );
  if (!points.length) return null;
  const box = { south: Infinity, west: Infinity, north: -Infinity, east: -Infinity };
  for (const { lat, lon } of points) {
    box.south = Math.min(box.south, lat);
    box.north = Math.max(box.north, lat);
    box.west = Math.min(box.west, lon);
    box.east = Math.max(box.east, lon);
  }
  return box;
}

const working = new Set<string>();

/** Gets heights for a course that has none, or whose newer map has grown past them. */
async function fill(course: SavedCourse) {
  const box = holesBox(course);
  if (!box || working.has(course.id)) return;
  const have = heightsFor(course.id);
  const covers = (lat: number, lon: number) => !!have && heightAt(have, { lat, lon }) !== null;
  if (covers(box.south, box.west) && covers(box.north, box.east)) return;
  working.add(course.id);
  try {
    await store.put(COLLECTION, course.id, await downloadHeights(course.id, box));
  } catch {
    // Tried again shortly. Until then the app says hills are unknown.
  } finally {
    working.delete(course.id);
  }
}

/** Fetches any missing heights in the background, now and every couple of minutes until they arrive. */
export function useHeightDownloads(courses: SavedCourse[]) {
  useEffect(() => {
    const go = () => {
      if (navigator.onLine) for (const course of courses) void fill(course);
    };
    go();
    // Costs nothing once every course has its heights.
    const timer = setInterval(go, RETRY_MS);
    window.addEventListener('online', go);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', go);
    };
  }, [courses]);
}
