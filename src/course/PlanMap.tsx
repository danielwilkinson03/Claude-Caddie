import { useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { LatLon } from '../types';
import type { Hazard } from './distances';
import type { XY } from './geo';
import type { Course, CourseHole } from './osm';
import { Credit, Ground, HazardBadges, pathOf, useSize } from './picture';
import { useBackdrop } from './photos';
import { legsOf, MAX_SPOTS } from './plan';
import type { Tee } from './plan';
import { fitHole } from './view';

/** How near a finger must land to pick up a spot. */
const GRAB_PX = 30;
/** A finger that moves less than this is a tap. */
const TAP_PX = 10;
const SWIPE_PX = 80;
/** Shorter lines than this on screen get no number of their own. */
const LABEL_PX = 80;

interface Props {
  course: Course;
  hole: CourseHole;
  line: LatLon[];
  mark: LatLon | null;
  tees: Tee[];
  tee: LatLon;
  green: LatLon | null;
  spots: LatLon[];
  hazards: Hazard[];
  onSpots: (spots: LatLon[]) => void;
  /** -1 for the hole before, 1 for the one after. */
  onSwipe: (by: -1 | 1) => void;
}

/** A hole to plan on: tap to add a spot, drag a spot to move it, swipe sideways for another hole. */
export function PlanMap({ course, hole, line, mark, tees, tee, green, spots, hazards, onSpots, onSwipe }: Props) {
  const [box, size] = useSize();
  const [moving, setMoving] = useState<{ index: number; spot: LatLon } | null>(null);
  const touch = useRef<{ start: XY; index: number; moved: boolean } | null>(null);
  const view = useMemo(
    // The spots too, because the map gets narrower when there are hazards to list beside it.
    () => fitHole(line, hole.green, null, size.w, size.h, [...tees.map((t) => t.at), ...spots], mark),
    [line, hole.green, size.w, size.h, tees, spots, mark],
  );
  const backdrop = useBackdrop(view, size.w, size.h);
  const shown = moving ? spots.map((s, i) => (i === moving.index ? moving.spot : s)) : spots;
  const legs = legsOf(tee, shown, green);

  const place = (e: PointerEvent<SVGSVGElement>): XY => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(size.w - 4, Math.max(4, e.clientX - r.left)), y: Math.min(size.h - 4, Math.max(4, e.clientY - r.top)) };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary) return;
    const start = place(e);
    const away = spots.map((s) => view.toScreen(s)).map((p) => Math.hypot(p.x - start.x, p.y - start.y));
    const nearest = Math.min(...away);
    touch.current = { start, index: nearest < GRAB_PX ? away.indexOf(nearest) : -1, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const t = touch.current;
    if (!t || !e.isPrimary) return;
    const now = place(e);
    if (Math.hypot(now.x - t.start.x, now.y - t.start.y) >= TAP_PX) t.moved = true;
    if (t.moved && t.index >= 0) setMoving({ index: t.index, spot: view.toMap(now) });
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    const t = touch.current;
    if (!t || !e.isPrimary) return;
    touch.current = null;
    setMoving(null);
    const now = place(e);
    const spot = view.toMap(now);
    const [dx, dy] = [now.x - t.start.x, now.y - t.start.y];
    if (t.index >= 0) {
      if (t.moved) onSpots(spots.map((s, i) => (i === t.index ? spot : s)));
    } else if (!t.moved) {
      if (spots.length < MAX_SPOTS) onSpots([...spots, spot]);
    } else if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
  };
  const cancel = () => {
    touch.current = null;
    setMoving(null);
  };

  const at = (p: LatLon) => view.toScreen(p);
  const start = at(tee);
  const pin = green && at(green);

  return (
    <div className={`hm-picture pv-map ${backdrop.shown ? 'photo' : ''}`} ref={box}>
      {size.w > 0 && size.h > 0 && (
        <svg
          width={size.w}
          height={size.h}
          role="img"
          aria-label={`Map of hole ${hole.number}. Tap to plan a shot.`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={cancel}
        >
          <Ground course={course} view={view} backdrop={backdrop} />
          <path className="hm-line" d={shown.length ? pathOf(view, [tee, ...shown, ...(green ? [green] : [])]) : pathOf(view, [tee, ...line.slice(1)])} />
          {pin && <circle className="hm-pin" cx={pin.x} cy={pin.y} r={5} />}
          <HazardBadges hazards={hazards} view={view} />
          <circle className="pv-tee" cx={start.x} cy={start.y} r={8} />
          {shown.map((s, i) => {
            const p = at(s);
            return (
              <g key={i} className="pv-spot">
                <circle cx={p.x} cy={p.y} r={15} />
                <text x={p.x} y={p.y + 6}>
                  {i + 1}
                </text>
              </g>
            );
          })}
          {shown.length > 0 &&
            legs.map((leg, i) => {
              const [a, b] = [at(leg.from), at(leg.to)];
              const long = Math.hypot(b.x - a.x, b.y - a.y);
              // A short one has no room for its number, which is also on the button below the map.
              if (long < LABEL_PX) return null;
              // Beside the line, on the side nearer the middle of the picture.
              const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
              const right = { x: (a.y - b.y) / long, y: (b.x - a.x) / long };
              const side = right.x * (size.w / 2 - middle.x) >= 0 ? 32 : -32;
              return (
                <text key={i} className="pv-leg" x={middle.x + right.x * side} y={middle.y + right.y * side + 8}>
                  {leg.yards}
                </text>
              );
            })}
        </svg>
      )}
      <Credit backdrop={backdrop} />
    </div>
  );
}
