// The compact form a course is saved in. Changing it needs a migration.
// Points are stored as steps from the previous point, in ten-millionths of a degree (about 1 cm).

import type { LatLon } from '../types';
import type { OsmElement } from './osm';

/** One list per unbroken run of points: lat, lon, then the step to each following point. */
type PackedLine = number[][];

export interface PackedElement extends Omit<OsmElement, 'geometry' | 'members' | 'bounds' | 'center'> {
  line?: PackedLine;
  members?: { type: string; ref: number; role: string; line?: PackedLine }[];
}

const UNIT = 1e7;
const KEEP_TAGS = /^(golf|golf:.*|leisure|holes|name|ref|par|handicap|handicap:men|dist:.*|natural|waterway|tunnel)$/;

function packLine(points: (LatLon | null)[]): PackedLine {
  const out: PackedLine = [];
  let run: number[] | null = null;
  let lat = 0;
  let lon = 0;
  for (const p of points) {
    if (!p) {
      run = null;
      continue;
    }
    if (!run) {
      out.push((run = []));
      lat = lon = 0;
    }
    const nextLat = Math.round(p.lat * UNIT);
    const nextLon = Math.round(p.lon * UNIT);
    run.push(nextLat - lat, nextLon - lon);
    lat = nextLat;
    lon = nextLon;
  }
  return out;
}

function unpackLine(line: PackedLine): (LatLon | null)[] {
  return line.flatMap((run, i) => {
    const points: (LatLon | null)[] = i ? [null] : [];
    let lat = 0;
    let lon = 0;
    for (let k = 0; k + 1 < run.length; k += 2) {
      lat += run[k]!;
      lon += run[k + 1]!;
      points.push({ lat: lat / UNIT, lon: lon / UNIT });
    }
    return points;
  });
}

/** Also drops what the app never reads. */
export function pack(e: OsmElement): PackedElement {
  const out: PackedElement = { type: e.type, id: e.id };
  if (e.tags) out.tags = Object.fromEntries(Object.entries(e.tags).filter(([k]) => KEEP_TAGS.test(k)));
  if (e.geometry) out.line = packLine(e.geometry);
  if (e.members)
    out.members = e.members
      .filter((m) => m.type === 'way')
      .map((m) => ({ type: m.type, ref: m.ref, role: m.role, ...(m.geometry && { line: packLine(m.geometry) }) }));
  return out;
}

export function unpack({ line, members, ...rest }: PackedElement): OsmElement {
  return {
    ...rest,
    ...(line && { geometry: unpackLine(line) }),
    ...(members && { members: members.map(({ line: l, ...m }) => ({ ...m, ...(l && { geometry: unpackLine(l) }) })) }),
  };
}
