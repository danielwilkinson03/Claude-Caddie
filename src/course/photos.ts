// Aerial photos under the course maps, saved on the phone so they show without signal.
// They come from the U.S. government's NAIP survey, which is free to keep. Google, Apple and similar photos aren't.
// They are only a picture: every distance comes from the map, never from a photo.
// Kept as files, outside `store`, because they are large and can be downloaded again, so backups don't need them.

import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { LatLon } from '../types';
import type { SavedCourse } from './download';
import type { XY } from './geo';
import { coursesIn } from './saved';
import type { CourseView } from './view';

const SERVICE = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage';
const FOLDER = 'photos';
const directory = Directory.Data;

/** Map squares are numbered the way web maps number them. NEAR shows a hole, FAR the whole course. */
const NEAR = 17;
const FAR = 15;
/** Pixels along each side. At NEAR that is about 30 cm of ground each, as sharp as the survey gets. */
const SIDE_PX = 768;
/** Room around the holes, for what else is on screen beside them. */
const NEAR_PAD_M = 120;
const FAR_PAD_M = 250;
/** Only the largest resorts come close to this. */
const MAX_SQUARES = 500;
/** More than this at once would strain the phone's memory. */
const MAX_NEAR_ON_SCREEN = 24;
const AT_ONCE = 4;
const GIVE_UP_AFTER = 4;
const TIMEOUT_MS = 40_000;
const RETRY_MS = 2 * 60_000;
const M_PER_DEGREE = 111_320;
/** Half the width of the web map's world, in its own metres. */
const HALF_WORLD = Math.PI * 6378137;

export interface Square {
  /** Also the file's name. */
  key: string;
  z: number;
  x: number;
  y: number;
}

const square = (z: number, x: number, y: number): Square => ({ key: `${z}-${x}-${y}`, z, x, y });

export function squarePosition(p: LatLon, z: number): XY {
  const s = Math.sin((p.lat * Math.PI) / 180);
  return {
    x: ((p.lon + 180) / 360) * 2 ** z,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z,
  };
}

/** The place `x` squares across and `y` squares down the map. Whole numbers are corners of squares. */
export function cornerAt(z: number, x: number, y: number): LatLon {
  return {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI,
    lon: (x / 2 ** z) * 360 - 180,
  };
}

/** Every square touching the box around some points. */
function squaresAround(points: LatLon[], z: number, padM = 0): Square[] {
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const padLat = padM / M_PER_DEGREE;
  const padLon = padLat / Math.cos((lats[0]! * Math.PI) / 180);
  const from = squarePosition({ lat: Math.max(...lats) + padLat, lon: Math.min(...lons) - padLon }, z);
  const to = squarePosition({ lat: Math.min(...lats) - padLat, lon: Math.max(...lons) + padLon }, z);
  const out: Square[] = [];
  for (let x = Math.floor(from.x); x <= Math.floor(to.x); x++)
    for (let y = Math.floor(from.y); y <= Math.floor(to.y); y++) out.push(square(z, x, y));
  return out;
}

const wanted = new WeakMap<SavedCourse, Square[]>();

/** What a course needs, the wide view first so there is soon something to show. */
export function squaresFor(course: SavedCourse): Square[] {
  let list = wanted.get(course);
  if (!list) {
    const holes = coursesIn(course).flatMap((c) => c.holes.map((h) => [...(h.line ?? []), ...(h.green?.rings.flat() ?? [])]));
    const points = holes.flat();
    const all = [
      ...(points.length ? squaresAround(points, FAR, FAR_PAD_M) : []),
      // Along each hole in short steps, so a long diagonal hole doesn't bring in everything beside it.
      ...holes.flatMap((h) =>
        h.slice(1).flatMap((b, i) => {
          const a = h[i]!;
          return Array.from({ length: 9 }, (_, k) => ({ lat: a.lat + ((b.lat - a.lat) * k) / 8, lon: a.lon + ((b.lon - a.lon) * k) / 8 }))
            .flatMap((p) => squaresAround([p], NEAR, NEAR_PAD_M));
        }),
      ),
    ];
    list = [...new Map(all.map((s) => [s.key, s])).values()].slice(0, MAX_SQUARES);
    wanted.set(course, list);
  }
  return list;
}

/** What is on the phone: the address of each photo, or null where the survey has no photo. */
type Saved = ReadonlyMap<string, string | null>;

let saved: Saved = new Map();
let opening: Promise<void> | null = null;
let folderUrl = '';
const listeners = new Set<() => void>();

function change(key: string, url: string | null | undefined) {
  const next = new Map(saved);
  if (url === undefined) next.delete(key);
  else next.set(key, url);
  saved = next;
  listeners.forEach((l) => l());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const useSaved = () => useSyncExternalStore(subscribe, () => saved);

const photoFile = (key: string) => `${FOLDER}/${key}.jpg`;
const urlOf = (key: string, base64: string) => (Capacitor.isNativePlatform() ? `${folderUrl}/${key}.jpg` : `data:image/jpeg;base64,${base64}`);

/** Lists the photos already on the phone. */
export function openPhotos(): Promise<void> {
  return (opening ??= (async () => {
    await Filesystem.mkdir({ path: FOLDER, directory, recursive: true }).catch(() => undefined); // Already there.
    if (Capacitor.isNativePlatform()) folderUrl = Capacitor.convertFileSrc((await Filesystem.getUri({ path: FOLDER, directory })).uri);
    const found = new Map(saved);
    for (const { name } of (await Filesystem.readdir({ path: FOLDER, directory })).files) {
      const [, key, kind] = name.match(/^(\d+-\d+-\d+)\.(jpg|none)$/) ?? [];
      if (!key) continue;
      const read = async () => (await Filesystem.readFile({ path: photoFile(key), directory })).data as string;
      found.set(key, kind === 'none' ? null : urlOf(key, Capacitor.isNativePlatform() ? '' : await read()));
    }
    saved = found;
    listeners.forEach((l) => l());
  })().catch((error: unknown) => {
    opening = null;
    throw error;
  }));
}

/** The photo as base64, or null when the survey doesn't cover the square. Throws when it can't be reached. */
export type LoadPhoto = (s: Square) => Promise<string | null>;

export function photoAddress({ z, x, y }: Square): string {
  const size = (2 * HALF_WORLD) / 2 ** z;
  const [west, north] = [x * size - HALF_WORLD, HALF_WORLD - y * size];
  const params = new URLSearchParams({
    bbox: [west, north - size, west + size, north].map((n) => n.toFixed(3)).join(','),
    bboxSR: '3857',
    imageSR: '3857',
    size: `${SIDE_PX},${SIDE_PX}`,
    format: 'jpg',
    compressionQuality: '80',
    interpolation: 'RSP_BilinearInterpolation',
    renderingRule: '{"rasterFunction":"NaturalColor"}',
    f: 'image',
  });
  return `${SERVICE}?${params}`;
}

/** Outside the area it covers, the service answers with one flat colour. */
async function isBlank(photo: Blob): Promise<boolean> {
  const picture = await createImageBitmap(photo);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const draw = canvas.getContext('2d', { willReadFrequently: true })!;
  draw.drawImage(picture, 0, 0, 32, 32);
  picture.close();
  const { data } = draw.getImageData(0, 0, 32, 32);
  return data.every((v, i) => Math.abs(v - data[i % 4]!) <= 3);
}

async function loadPhoto(s: Square): Promise<string | null> {
  const reply = await fetch(photoAddress(s), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const photo = await reply.blob();
  // Its errors arrive as text with an "OK" status.
  if (!reply.ok || !photo.type.startsWith('image/')) throw new Error(`No photo (HTTP ${reply.status})`);
  if (await isBlank(photo)) return null;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]!);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });
}

async function keep(key: string, base64: string | null) {
  // Written under another name first, so closing the app halfway can't leave half a photo.
  const part = `${FOLDER}/${key}.part`;
  await Filesystem.writeFile({ path: part, directory, data: base64 ?? 'AA==' });
  await Filesystem.rename({ from: part, to: base64 === null ? `${FOLDER}/${key}.none` : photoFile(key), directory });
  change(key, base64 === null ? null : urlOf(key, base64));
}

/** Gets whatever these courses are still missing. Stops early when the service can't be reached. */
export async function downloadPhotos(courses: SavedCourse[], load: LoadPhoto = loadPhoto): Promise<void> {
  await openPhotos();
  // Courses beside each other share squares.
  const todo = [...new Map(courses.flatMap(squaresFor).map((s) => [s.key, s])).values()].filter((s) => !saved.has(s.key));
  let failures = 0;
  const work = async () => {
    for (let s = todo.shift(); s && failures < GIVE_UP_AFTER; s = todo.shift()) {
      try {
        await keep(s.key, await load(s));
      } catch {
        failures++;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}

let queue: Promise<void> = Promise.resolve();

/** Fetches missing photos in the background while the app is open, now and every couple of minutes until they arrive. */
export function usePhotoDownloads(courses: SavedCourse[]) {
  useEffect(() => {
    let stopped = false;
    let waiting = false;
    const go = () => {
      if (waiting) return;
      waiting = true;
      // One run at a time, so a course downloaded while another is still coming in gets its turn.
      queue = queue
        .then(async () => {
          if (stopped) return;
          await openPhotos();
          if (navigator.onLine) await downloadPhotos(courses);
        })
        // Tried again shortly. Until then the drawn map shows.
        .catch(() => undefined)
        .finally(() => {
          waiting = false;
        });
    };
    go();
    // Costs nothing once every photo is here.
    const timer = setInterval(go, RETRY_MS);
    window.addEventListener('online', go);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', go);
    };
  }, [courses]);
}

/** How many of a course's photo squares are on the phone, and whether any has a photo. */
export function usePhotoProgress(course: SavedCourse | undefined): { done: number; total: number; some: boolean } {
  const have = useSaved();
  return useMemo(() => {
    const all = course ? squaresFor(course) : [];
    return { done: all.filter((s) => have.has(s.key)).length, total: all.length, some: all.some((s) => have.get(s.key)) };
  }, [course, have]);
}

export interface PlacedPhoto {
  key: string;
  url: string;
  /** Places a picture one unit wide and high on the screen. */
  transform: string;
}

export interface Backdrop {
  photos: PlacedPhoto[];
  /** Photos can stand in for the drawn map. */
  shown: boolean;
  /** Part of the picture has no photo, so the drawing is needed behind it. */
  gaps: boolean;
}

const NOTHING: Backdrop = { photos: [], shown: false, gaps: true };

/** The photos behind one picture. Falls back to the drawn map until there are enough of them. */
export function backdropFor(have: Saved, view: CourseView, w: number, h: number): Backdrop {
  if (!(w > 0 && h > 0)) return NOTHING;
  const corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }].map(view.toMap);
  const onScreen = (z: number) =>
    squaresAround(corners, z).filter((s) => {
      const p = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([dx, dy]) => view.toScreen(cornerAt(z, s.x + dx!, s.y + dy!)));
      return Math.max(...p.map((q) => q.x)) > 0 && Math.min(...p.map((q) => q.x)) < w && Math.max(...p.map((q) => q.y)) > 0 && Math.min(...p.map((q) => q.y)) < h;
    });
  const place = (squares: Square[]): PlacedPhoto[] =>
    squares.flatMap((s) => {
      const url = have.get(s.key);
      if (!url) return [];
      const [o, right, down] = [[0, 0], [1, 0], [0, 1]].map(([dx, dy]) => view.toScreen(cornerAt(s.z, s.x + dx!, s.y + dy!))) as [XY, XY, XY];
      const matrix = [right.x - o.x, right.y - o.y, down.x - o.x, down.y - o.y, o.x, o.y].map((n) => n.toFixed(3));
      return [{ key: s.key, url, transform: `matrix(${matrix.join(' ')})` }];
    });
  const known = (squares: Square[]) => squares.every((s) => have.has(s.key)) && squares.some((s) => have.get(s.key));
  const full = (squares: Square[]) => squares.every((s) => have.get(s.key));

  const near = onScreen(NEAR);
  const sharp = near.length <= MAX_NEAR_ON_SCREEN ? near : [];
  if (sharp.length && full(sharp)) return { photos: place(sharp), shown: true, gaps: false };
  const far = onScreen(FAR);
  if (!known(far)) return NOTHING;
  return { photos: [...place(far), ...place(sharp)], shown: true, gaps: !full(far) };
}

export function useBackdrop(view: CourseView, w: number, h: number): Backdrop {
  const have = useSaved();
  return useMemo(() => backdropFor(have, view, w, h), [have, view, w, h]);
}

/** A photo that won't open is removed, so that it is downloaded again. */
export function dropPhoto(key: string) {
  change(key, undefined);
  void Filesystem.deleteFile({ path: photoFile(key), directory }).catch(() => undefined);
}
