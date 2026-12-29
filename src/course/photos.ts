// Aerial photos under the course maps, saved on the phone so they show without signal.
// They come from the U.S. government's NAIP survey, which is free to keep. Google, Apple and similar photos aren't.
// They are only a picture: every distance comes from the map, never from a photo.
// Kept as files, outside `store`, because they are large and can be downloaded again, so backups don't need them.

import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { LatLon } from '../types';
import type { SavedCourse } from './download';
import { densify, pointInRing } from './geo';
import type { XY } from './geo';
import { mapOf } from './saved';
import { PATCH_M } from './outline';
import type { Patch, Traceable } from './outline';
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
/** The whole-course picture is nearly square, so a long, narrow course has a lot of ground on screen beside it. */
const FAR_SHAPE = 1.3;
/** Only the largest resorts come close to this. */
const MAX_SQUARES = 500;
/** More than this at once would strain the phone's memory. */
const MAX_NEAR_ON_SCREEN = 24;
const AT_ONCE = 6;
/** Failures in a row. */
const GIVE_UP_AFTER = 6;
const TIMEOUT_MS = 40_000;
const RETRY_MS = 2 * 60_000;
const SLOWEST_RETRY_MS = 30 * 60_000;
/** The survey grows, and a service can have a bad day, so "no photo here" is checked again after this long. */
const RECHECK_MS = 30 * 24 * 60 * 60_000;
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

/** The box around some points, widened to the shape of the picture. */
function pictureBox(points: LatLon[]): LatLon[] {
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const perLon = Math.cos((south * Math.PI) / 180);
  const half = (Math.max(north - south, (east - west) * perLon) / 2) * FAR_SHAPE;
  const middle = { lat: (south + north) / 2, lon: (west + east) / 2 };
  return [-half, half].map((d) => ({ lat: middle.lat + d, lon: middle.lon + d / perLon }));
}

/** Every square with some of an area in it, so a long, bent property doesn't bring in everything beside it. */
function squaresOver(ring: LatLon[]): Square[] {
  const corners = ring.map((p) => squarePosition(p, NEAR));
  return squaresAround(ring, NEAR).filter((s) => {
    const probes = [0.5, 0, 1].flatMap((dx) => [0.5, 0, 1].map((dy) => ({ x: s.x + dx, y: s.y + dy })));
    return (
      probes.some((p) => pointInRing(p, corners)) ||
      densify(corners, 0.2).some((p) => Math.floor(p.x) === s.x && Math.floor(p.y) === s.y)
    );
  });
}

const wanted = new WeakMap<SavedCourse, Square[]>();

/** What a course needs, the wide view first so there is soon something to show. */
export function squaresFor(course: SavedCourse): Square[] {
  let list = wanted.get(course);
  if (!list) {
    const { courses, boundary } = mapOf(course);
    const holes = courses.flatMap((c) => c.holes.map((h) => [...(h.line ?? []), ...(h.green?.rings.flat() ?? [])]));
    // Holes that aren't on the map could be anywhere on the property, and he needs photos of them to place them.
    const missing = !courses.length || courses.some((c) => c.holes.some((h) => !h.line));
    const grounds = missing ? boundary : [];
    const points = [...holes.flat(), ...grounds.flat()];
    const all = [
      ...(points.length ? squaresAround(pictureBox(points), FAR, FAR_PAD_M) : []),
      // Along each hole in short steps, so a long diagonal hole doesn't bring in everything beside it.
      ...holes.flatMap((h) =>
        h.slice(1).flatMap((b, i) => {
          const a = h[i]!;
          return Array.from({ length: 9 }, (_, k) => ({ lat: a.lat + ((b.lat - a.lat) * k) / 8, lon: a.lon + ((b.lon - a.lon) * k) / 8 }))
            .flatMap((p) => squaresAround([p], NEAR, NEAR_PAD_M));
        }),
      ),
      ...grounds.flatMap(squaresOver),
    ];
    list = [...new Map(all.map((s) => [s.key, s])).values()].slice(0, MAX_SQUARES);
    wanted.set(course, list);
  }
  return list;
}

export interface Photo {
  url: string;
  /** False when the survey stops partway across. The rest is see-through. */
  whole: boolean;
}

/** What is on the phone. Null is a square that the survey has no photo of. */
type Saved = ReadonlyMap<string, Photo | null>;

let saved: Saved = new Map();
/** The last photo couldn't be written, most likely because the phone is full. */
let cantSave = false;
let opening: Promise<void> | null = null;
let folderUrl = '';
const listeners = new Set<() => void>();

function change(key: string, photo: Photo | null | undefined) {
  const next = new Map(saved);
  if (photo === undefined) next.delete(key);
  else next.set(key, photo);
  saved = next;
  listeners.forEach((l) => l());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const useSaved = () => useSyncExternalStore(subscribe, () => saved);

/** A photo as it arrives, in base64. Whole ones are JPEG. PNG is for the rest, because it can be see-through. */
export interface Picture {
  base64: string;
  whole: boolean;
}

/** The file's ending says what is in it. */
const fileOf = (key: string, picture: { whole: boolean } | null) => `${key}.${picture ? (picture.whole ? 'jpg' : 'png') : 'none'}`;

const photoOf = (key: string, { base64, whole }: Picture): Photo => ({
  url: Capacitor.isNativePlatform() ? `${folderUrl}/${fileOf(key, { whole })}` : `data:image/${whole ? 'jpeg' : 'png'};base64,${base64}`,
  whole,
});

/** Lists the photos already on the phone. */
export function openPhotos(): Promise<void> {
  return (opening ??= (async () => {
    await Filesystem.mkdir({ path: FOLDER, directory, recursive: true }).catch(() => undefined); // Already there.
    if (Capacitor.isNativePlatform()) folderUrl = Capacitor.convertFileSrc((await Filesystem.getUri({ path: FOLDER, directory })).uri);
    const found = new Map(saved);
    for (const { name, mtime } of (await Filesystem.readdir({ path: FOLDER, directory })).files) {
      const [, key, kind] = name.match(/^(\d+-\d+-\d+)\.(jpg|png|none)$/) ?? [];
      if (!key) continue;
      if (kind === 'none') {
        if (!found.has(key) && Date.now() - mtime < RECHECK_MS) found.set(key, null);
        continue;
      }
      const base64 = Capacitor.isNativePlatform() ? '' : ((await Filesystem.readFile({ path: `${FOLDER}/${name}`, directory })).data as string);
      found.set(key, photoOf(key, { base64, whole: kind === 'jpg' }));
    }
    saved = found;
    listeners.forEach((l) => l());
  })().catch((error: unknown) => {
    opening = null;
    throw error;
  }));
}

/** The photo, or null when the survey doesn't cover the square. Throws when it can't be reached. */
export type LoadPhoto = (s: Square) => Promise<Picture | null>;

export function photoAddress({ z, x, y }: Square): string {
  const size = (2 * HALF_WORLD) / 2 ** z;
  const [west, north] = [x * size - HALF_WORLD, HALF_WORLD - y * size];
  const params = new URLSearchParams({
    bbox: [west, north - size, west + size, north].map((n) => n.toFixed(3)).join(','),
    bboxSR: '3857',
    imageSR: '3857',
    size: `${SIDE_PX},${SIDE_PX}`,
    // JPEG, or PNG where part of the square has no photo.
    format: 'jpgpng',
    compressionQuality: '80',
    interpolation: 'RSP_BilinearInterpolation',
    renderingRule: '{"rasterFunction":"NaturalColor"}',
    f: 'image',
  });
  return `${SERVICE}?${params}`;
}

/** A square with no photo at all is see-through, or one flat colour. */
async function isBlank(photo: Blob): Promise<boolean> {
  const picture = await createImageBitmap(photo);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const draw = canvas.getContext('2d', { willReadFrequently: true })!;
  draw.drawImage(picture, 0, 0, 64, 64);
  picture.close();
  const { data } = draw.getImageData(0, 0, 64, 64);
  return data.every((v, i) => Math.abs(v - data[i % 4]!) <= 3);
}

async function loadPhoto(s: Square): Promise<Picture | null> {
  const reply = await fetch(photoAddress(s), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const photo = await reply.blob();
  // Its errors arrive as text with an "OK" status.
  if (!reply.ok || !photo.type.startsWith('image/')) throw new Error(`No photo (HTTP ${reply.status})`);
  if (await isBlank(photo)) return null;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ base64: (reader.result as string).split(',')[1]!, whole: photo.type === 'image/jpeg' });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });
}

async function keep(key: string, picture: Picture | null) {
  // Written under another name first, so closing the app halfway can't leave half a photo.
  const part = `${FOLDER}/${key}.part`;
  await Filesystem.writeFile({ path: part, directory, data: picture?.base64 ?? 'AA==' });
  await Filesystem.rename({ from: part, to: `${FOLDER}/${fileOf(key, picture)}`, directory });
  change(key, picture && photoOf(key, picture));
}

/** Gets whatever these courses are still missing. Stops early when the service can't be reached. */
export async function downloadPhotos(courses: SavedCourse[], load: LoadPhoto = loadPhoto, stop = () => false): Promise<void> {
  await openPhotos();
  // Courses beside each other share squares.
  const todo = [...new Map(courses.flatMap(squaresFor).map((s) => [s.key, s])).values()].filter((s) => !saved.has(s.key));
  let failures = 0;
  const work = async () => {
    for (let s = todo.shift(); s && failures < GIVE_UP_AFTER && !stop(); s = todo.shift()) {
      let picture: Picture | null;
      try {
        picture = await load(s);
        failures = 0;
      } catch {
        // The service drops a request now and then, so this one goes to the back of the line.
        failures++;
        todo.push(s);
        continue;
      }
      try {
        await keep(s.key, picture);
        cantSave = false;
      } catch {
        // Fetching more would only use up data.
        todo.length = 0;
        cantSave = true;
        listeners.forEach((l) => l());
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
}

let queue: Promise<void> = Promise.resolve();
let getMissing: (() => void) | null = null;

/**
 * Fetches missing photos in the background while the app is open. While photos are missing it keeps trying, less and
 * less often. On the round screen, pass only the course being played, to spare the battery and a weak signal.
 */
export function usePhotoDownloads(courses: SavedCourse[]) {
  // Saving anything, such as a shot, makes a new list. Only a new or updated course should start this again.
  const which = courses.map((c) => `${c.id}@${c.downloadedAt}`).join();
  const latest = useRef(courses);
  useEffect(() => {
    latest.current = courses;
  });
  useEffect(() => {
    let stopped = false;
    let waiting = false;
    let pause = RETRY_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      if (waiting) return;
      waiting = true;
      clearTimeout(timer);
      // One run at a time, so a course downloaded while another is still coming in gets its turn.
      queue = queue
        .then(async () => {
          if (stopped) return;
          await openPhotos();
          const before = saved.size;
          if (navigator.onLine) await downloadPhotos(latest.current, loadPhoto, () => stopped);
          // A patchy connection that gets some through is worth trying again soon.
          if (saved.size > before) pause = RETRY_MS;
        })
        // Until the next try the drawn map shows.
        .catch(() => undefined)
        .finally(() => {
          waiting = false;
          if (stopped || latest.current.flatMap(squaresFor).every((s) => saved.has(s.key))) return;
          timer = setTimeout(go, pause);
          pause = Math.min(pause * 2, SLOWEST_RETRY_MS);
        });
    };
    const online = () => {
      pause = RETRY_MS;
      go();
    };
    go();
    getMissing = go;
    window.addEventListener('online', online);
    return () => {
      stopped = true;
      if (getMissing === go) getMissing = null;
      clearTimeout(timer);
      window.removeEventListener('online', online);
    };
  }, [which]);
}

/** How many of a course's photo squares are on the phone, and whether any has a photo. `cantSave` means the phone has no room. */
export function usePhotoProgress(course: SavedCourse | undefined): { done: number; total: number; some: boolean; cantSave: boolean } {
  const have = useSaved();
  const full = useSyncExternalStore(subscribe, () => cantSave);
  return useMemo(() => {
    const all = course ? squaresFor(course) : [];
    return { done: all.filter((s) => have.has(s.key)).length, total: all.length, some: all.some((s) => have.get(s.key)), cantSave: full };
  }, [course, have, full]);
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
      const url = have.get(s.key)?.url;
      if (!url) return [];
      const [o, right, down] = [[0, 0], [1, 0], [0, 1]].map(([dx, dy]) => view.toScreen(cornerAt(s.z, s.x + dx!, s.y + dy!))) as [XY, XY, XY];
      const matrix = [right.x - o.x, right.y - o.y, down.x - o.x, down.y - o.y, o.x, o.y].map((n) => n.toFixed(3));
      return [{ key: s.key, url, transform: `matrix(${matrix.join(' ')})` }];
    });
  const full = (squares: Square[]) => squares.every((s) => have.get(s.key)?.whole);

  const near = onScreen(NEAR);
  const sharp = near.length <= MAX_NEAR_ON_SCREEN ? near : [];
  if (sharp.length && full(sharp)) return { photos: place(sharp), shown: true, gaps: false };
  const far = onScreen(FAR);
  const photos = [...place(far), ...place(sharp)];
  // A square he has can still be missing beside him when he is far from the hole. The one in the middle matters most.
  const middle = squarePosition(view.toMap({ x: w / 2, y: h / 2 }), FAR);
  const started = photos.length > 0 && have.has(square(FAR, Math.floor(middle.x), Math.floor(middle.y)).key);
  return started && far.filter((s) => have.has(s.key)).length * 2 >= far.length ? { photos, shown: true, gaps: !full(far) } : NOTHING;
}

export function useBackdrop(view: CourseView, w: number, h: number): Backdrop {
  const have = useSaved();
  return useMemo(() => backdropFor(have, view, w, h), [have, view, w, h]);
}

const hidden = new Set<string>();

/**
 * Stops showing a photo that won't open. The file stays, because it may only be a passing problem and there may be no
 * signal to replace it. With signal, a new copy is written over it, once.
 */
export function hidePhoto(key: string) {
  change(key, hidden.has(key) ? null : undefined);
  if (hidden.has(key)) return;
  hidden.add(key);
  getMissing?.();
}

/** How sharp a cut-out needs to be. Finer only makes the search slower. */
const PATCH_PX: Record<Traceable, number> = { green: 200, bunker: 200, water: 260 };

/**
 * The photo around a spot, for finding the edge of what is there, and a way back from its pixels to the map. Null when
 * the phone doesn't have all of it.
 */
export async function cutPatch(at: LatLon, kind: Traceable): Promise<{ patch: Patch; toMap: (p: XY) => LatLon } | null> {
  const size = PATCH_PX[kind];
  const squareM = ((2 * HALF_WORLD) / 2 ** NEAR) * Math.cos((at.lat * Math.PI) / 180);
  const across = PATCH_M[kind] / squareM;
  const middle = squarePosition(at, NEAR);
  const [left, top] = [middle.x - across / 2, middle.y - across / 2];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const draw = canvas.getContext('2d', { willReadFrequently: true })!;
  try {
    for (let x = Math.floor(left); x <= Math.floor(left + across); x++)
      for (let y = Math.floor(top); y <= Math.floor(top + across); y++) {
        const url = saved.get(square(NEAR, x, y).key)?.url;
        if (!url) return null;
        const picture = new Image();
        picture.src = url;
        await picture.decode();
        const side = size / across;
        // A touch over size, so no seam between two photos looks like an edge.
        draw.drawImage(picture, (x - left) * side, (y - top) * side, side + 0.5, side + 0.5);
      }
    const { data } = draw.getImageData(0, 0, size, size);
    return {
      patch: { size, rgba: data, metresPerPx: PATCH_M[kind] / size },
      toMap: (p) => cornerAt(NEAR, left + ((p.x + 0.5) / size) * across, top + ((p.y + 0.5) / size) * across),
    };
  } catch {
    return null; // A photo that won't open. He can still tap round the edge himself.
  }
}
