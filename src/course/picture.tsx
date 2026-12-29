// Pieces of a course picture shared by the in-round map and the course preview.

import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { LatLon } from '../types';
import './course.css';
import type { GreenDistances, Hazard } from './distances';
import { hazardName } from './holeDistances';
import type { Course, FeatureKind } from './osm';
import { hidePhoto } from './photos';
import type { Backdrop } from './photos';
import type { CourseView } from './view';

/** Painted in this order, so greens and sand sit on top of fairways. */
const LAYERS: FeatureKind[] = ['fairway', 'water', 'tee', 'green', 'bunker'];

/** The size on screen of the element given the ref. Zero until it is laid out. */
export function useSize() {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [box, size] as const;
}

export function pathOf(view: CourseView, points: LatLon[], close = false): string {
  const d = points.map((p) => view.toScreen(p)).map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`);
  return `M${d.join('L')}${close ? 'Z' : ''}`;
}

/** On a photo only the greens are outlined, because the green distances are measured to that outline. */
const ON_PHOTO: FeatureKind[] = ['green'];

/** The course itself: aerial photos where the phone has them, and the drawn map where it doesn't. */
export const Ground = memo(function Ground({ course, view, backdrop }: { course: Course; view: CourseView; backdrop: Backdrop }) {
  return (
    <>
      {backdrop.gaps && <MapShapes course={course} view={view} layers={LAYERS} />}
      {backdrop.photos.map((p) => (
        // A touch over size, so no hairline shows between neighbours.
        <image key={p.key} className="hm-photo" href={p.url} width={1.002} height={1.002} preserveAspectRatio="none" transform={p.transform} onError={() => hidePhoto(p.key)} />
      ))}
      {backdrop.shown && (
        <g className="hm-outline">
          <MapShapes course={course} view={view} layers={ON_PHOTO} />
        </g>
      )}
    </>
  );
});

export function Credit({ backdrop, children }: { backdrop: Backdrop; children?: string }) {
  return (
    <span className="hm-credit">
      © OpenStreetMap{backdrop.shown && ' · Photo: USDA, USGS'}
      {children}
    </span>
  );
}

/** Redrawn only when the view changes, because a big course has thousands of points. */
const MapShapes = memo(function MapShapes({ course, view, layers }: { course: Course; view: CourseView; layers: FeatureKind[] }) {
  return layers.map((kind) => (
    <g key={kind} className={`hm-${kind}`}>
      {course.features
        .filter((f) => f.kind === kind && view.shows(f))
        .map((f) => (
          <g key={f.id}>
            {f.rings.length > 0 && <path d={f.rings.map((r) => pathOf(view, r, true)).join('')} />}
            {f.lines.length > 0 && <path className="open" d={f.lines.map((l) => pathOf(view, l)).join('')} />}
          </g>
        ))}
    </g>
  ));
});

/** `roughYards` is how far off weak GPS could be, or null when the position is good. `flag` is how far his own flag spot is. */
export function GreenNumbers({ green, roughYards = null, marked, fromPhoto = false, unchecked = false, flag = null }: { green: GreenDistances | null; roughYards?: number | null; marked: boolean; fromPhoto?: boolean; unchecked?: boolean; flag?: number | null }) {
  const rough = roughYards !== null;
  const center = green?.onGreen ? 'On the green' : rough ? `Center, ±${roughYards} yd${unchecked ? ', not checked' : ''}` : marked ? 'Center, your mark' : unchecked ? 'Center, not checked' : fromPhoto ? 'Center, from photo' : 'Center';
  return (
    <div className={`hm-green ${rough ? 'rough' : ''}`} aria-label="Yards to the green">
      {!marked && (
        <span>
          <small>Front</small>
          <b>{green?.front ?? '–'}</b>
        </span>
      )}
      <span className="hm-center">
        <small>{center}</small>
        <b>{green?.center ?? '–'}</b>
      </span>
      {!marked && (
        <span>
          <small>Back</small>
          <b>{green?.back ?? '–'}</b>
        </span>
      )}
      {flag !== null && (
        <span className="hm-flag-yards">
          <small>Flag spot</small>
          <b>{flag}</b>
        </span>
      )}
    </div>
  );
}

/** The flag where he put it. The foot of the pole is the spot. */
export function FlagMark({ at, big = false }: { at: { x: number; y: number }; big?: boolean }) {
  return (
    <g className="hm-flag" transform={`translate(${at.x} ${at.y}) scale(${big ? 1.7 : 1})`}>
      <circle r={3.5} />
      <path className="pole" d="M0,0V-30" />
      <path className="cloth" d="M0,-31L19,-24 0,-17Z" />
    </g>
  );
}

/** Numbered to match the badges on the map. */
export function HazardList({ hazards }: { hazards: Hazard[] }) {
  if (!hazards.length) return null;
  return (
    <ol className="hm-hazards" aria-label="Hazards ahead">
      {hazards.map((h, i) => (
        <li key={i} className={h.kind}>
          <small>
            <i>{i + 1}</i>
            {hazardName(h)}
          </small>
          <b>{h.reach}</b>
          {h.carry !== null && <span>clear {h.carry}</span>}
        </li>
      ))}
    </ol>
  );
}

export function HazardBadges({ hazards, view }: { hazards: Hazard[]; view: CourseView }) {
  return hazards.map((h, i) => {
    const p = view.toScreen(h.at);
    return (
      <g key={i} className={`hm-badge ${h.kind}`}>
        <circle cx={p.x} cy={p.y} r={11} />
        <text x={p.x} y={p.y + 5}>
          {i + 1}
        </text>
      </g>
    );
  });
}
