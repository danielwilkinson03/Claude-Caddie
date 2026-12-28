// Finds and downloads courses from OpenStreetMap. This is the only course code that needs a connection.
// Only a location or the typed name is sent. Never anything about rounds, shots or clubs.

import { distanceMetres } from './geo';
import type { LatLon } from './geo';
import { parseCourses } from './osm';
import type { OsmElement } from './osm';

/** Public copies of the same map database, tried in order. */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const NEARBY_M = 25_000;

export interface FoundCourse {
  /** "way/123" or "relation/123" */
  id: string;
  name: string;
  place: string;
  /** Metres to the middle of the property, when searched by location. */
  awayM: number | null;
  bounds: { minlat: number; minlon: number; maxlat: number; maxlon: number };
}

/** The saved form of a course. `format` only changes if this shape does, and then needs a migration. */
export interface SavedCourse {
  format: 1;
  id: string;
  name: string;
  downloadedAt: number;
  elements: OsmElement[];
}

/** An error whose message is written for the screen. */
export class CourseError extends Error {}

const OFFLINE = 'No connection. Courses you already downloaded still work.';
const BUSY = 'The map service is busy. Try again in a minute.';

async function getJson(url: string, init: RequestInit | undefined, timeoutMs: number): Promise<unknown> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: stop.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

async function overpass(query: string): Promise<OsmElement[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new CourseError(OFFLINE);
  for (let round = 0; round < 2; round++) {
    for (const url of OVERPASS) {
      try {
        const body = new URLSearchParams({ data: query });
        const json = (await getJson(url, { method: 'POST', body }, 45_000)) as { elements?: OsmElement[]; remark?: string };
        // A remark about an error means the answer was cut short, so part of the course could be missing.
        if (Array.isArray(json.elements) && !/error/i.test(json.remark ?? '')) return json.elements;
      } catch {
        // Try the next copy.
      }
    }
    if (round === 0) await new Promise((r) => setTimeout(r, 3000));
  }
  throw new CourseError(BUSY);
}

export async function findNearby(at: LatLon): Promise<FoundCourse[]> {
  const elements = await overpass(
    `[out:json][timeout:30];wr[leisure=golf_course][name]!(around:${NEARBY_M},${at.lat.toFixed(4)},${at.lon.toFixed(4)});out tags bb;`,
  );
  return elements
    .filter((e) => e.bounds && e.tags?.name)
    .map((e) => {
      const b = e.bounds!;
      const middle = { lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 };
      return {
        id: `${e.type}/${e.id}`,
        name: e.tags!.name!,
        place: e.tags!['addr:city'] ?? '',
        awayM: distanceMetres(at, middle),
        bounds: b,
      };
    })
    .sort((a, b) => a.awayM - b.awayM);
}

interface Place {
  osm_type: string;
  osm_id: number;
  category?: string;
  type: string;
  name?: string;
  display_name: string;
  boundingbox: [string, string, string, string];
}

export async function findByName(text: string): Promise<FoundCourse[]> {
  const ask = async (q: string) => {
    const params = new URLSearchParams({ q, format: 'jsonv2', limit: '20' });
    let places: Place[];
    try {
      places = (await getJson(`${NOMINATIM}?${params}`, undefined, 20_000)) as Place[];
    } catch {
      throw new CourseError(typeof navigator !== 'undefined' && navigator.onLine === false ? OFFLINE : BUSY);
    }
    return places.filter((p) => p.type === 'golf_course' && (p.osm_type === 'way' || p.osm_type === 'relation'));
  };
  let places = await ask(text);
  if (!places.length && !/golf/i.test(text)) {
    // The service allows one request a second.
    await new Promise((r) => setTimeout(r, 1100));
    places = await ask(`${text} golf course`);
  }
  return places.map((p) => {
    const [minlat, maxlat, minlon, maxlon] = p.boundingbox.map(Number) as [number, number, number, number];
    const parts = p.display_name.split(', ');
    return {
      id: `${p.osm_type}/${p.osm_id}`,
      name: p.name || parts[0]!,
      place: parts.slice(-4, -2).join(', '),
      awayM: null,
      bounds: { minlat, minlon, maxlat, maxlon },
    };
  });
}

export function courseQuery(found: Pick<FoundCourse, 'id' | 'bounds'>): string {
  const [type, id] = found.id.split('/');
  const pad = 0.002;
  const b = found.bounds;
  const box = [b.minlat - pad, b.minlon - pad, b.maxlat + pad, b.maxlon + pad].map((n) => n.toFixed(6)).join(',');
  const shapes = '^(green|tee|fairway|bunker|water_hazard|lateral_water_hazard)$|;';
  // Lakes, rivers and coast can be enormous, so those are cut off at the edge of the course.
  return `[out:json][timeout:40];
${type}(${id});out geom;
(way[golf=hole](${box});wr[golf~"${shapes}"](${box});rel[golf=course](${box}););out geom;
(wr[natural=water][golf!~"."](${box});way[waterway~"^(stream|river|ditch|drain|canal)$"](${box});way[natural=coastline](${box}););out geom(${box});`;
}

const KEEP_TAGS = /^(golf|golf:.*|leisure|name|ref|par|handicap|handicap:men|dist:.*|natural|waterway|tunnel)$/;

/** Drops what the app never reads, so a course takes little room on the phone. */
export function slim(e: OsmElement): OsmElement {
  const points = (g: (LatLon | null)[] | undefined) => g?.map((p) => p && { lat: p.lat, lon: p.lon });
  const out: OsmElement = { type: e.type, id: e.id };
  if (e.tags) out.tags = Object.fromEntries(Object.entries(e.tags).filter(([k]) => KEEP_TAGS.test(k)));
  if (e.geometry) out.geometry = points(e.geometry);
  if (e.members)
    out.members = e.members
      .filter((m) => m.type === 'way')
      .map((m) => ({ type: m.type, ref: m.ref, role: m.role, ...(m.geometry && { geometry: points(m.geometry) }) }));
  return out;
}

export async function downloadCourse(found: FoundCourse, now: number): Promise<SavedCourse> {
  if (!/^(way|relation)\/\d+$/.test(found.id)) throw new CourseError('That course could not be read.');
  const elements = (await overpass(courseQuery(found))).map(slim);
  if (!parseCourses(found.id, found.name, elements).length)
    throw new CourseError(`${found.name} is on the map, but its holes aren't drawn yet, so there are no distances for it.`);
  return { format: 1, id: found.id, name: found.name, downloadedAt: now, elements };
}
