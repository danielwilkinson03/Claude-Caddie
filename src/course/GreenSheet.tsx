import { useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { store, useDoc } from '../storage/store';
import type { LatLon, Round } from '../types';
import { Sheet } from '../ui/Sheet';
import { centroid, distanceYards, pointInRing, projectionAt } from './geo';
import type { XY } from './geo';
import { mainRing } from './osm';
import type { Course, CourseHole, Feature } from './osm';
import { Credit, FlagMark, Ground, useSize } from './picture';
import { useBackdrop } from './photos';
import { bearingTo, describeTilt } from './tools';
import { fitGreen } from './view';

/** A finger that moves less than this is a tap. */
const TAP_PX = 10;
/** Nearer than this, a few steps would swing the picture round, so the way the hole plays is used. */
const BESIDE_YD = 45;

/** Always changes the latest saved round, because a shot can be saved while the green is open. */
function setFlag(roundId: string, hole: number, spot: LatLon | null) {
  const round = store.get('rounds', roundId);
  if (!round) return;
  const { [hole]: _old, ...flags }: NonNullable<Round['flags']> = round.flags ?? {};
  void store.put('rounds', roundId, { ...round, flags: spot ? { ...flags, [hole]: { lat: spot.lat, lon: spot.lon } } : flags });
}

interface Props {
  roundId: string;
  course: Course;
  hole: CourseHole;
  green: Feature;
  number: number;
  me: LatLon | null;
  roughYards: number | null;
  flag: LatLon | null;
  onClose: () => void;
}

/** The green up close: he puts the flag where he sees it, and the overall slope is shown when the height data can tell. */
export function GreenSheet({ roundId, course, hole, green, number, me, roughYards, flag, onClose }: Props) {
  const [box, size] = useSize();
  const [moving, setMoving] = useState<LatLon | null>(null);
  const touch = useRef<{ start: XY; flag: XY | null; moved: boolean } | null>(null);
  const slopes = useDoc('greenSlopes', course.id);
  const { ring, middle, inside } = useMemo(() => {
    const flat = projectionAt(green.rings[0]![0]!);
    const xy = mainRing(green, flat.toXY)!;
    return { ring: xy.map(flat.toLatLon), middle: flat.toLatLon(centroid(xy)), inside: (p: LatLon) => pointInRing(flat.toXY(p), xy) };
  }, [green]);
  // Settled when it opens, so the green doesn't turn under his finger as he walks.
  const [facing] = useState(() => {
    if (me && distanceYards(me, middle) > BESIDE_YD) return bearingTo(me, middle);
    const before = [...(hole.line ?? [])].reverse().find((p) => distanceYards(p, middle) > BESIDE_YD);
    return before ? bearingTo(before, middle) : 0;
  });
  const view = useMemo(() => fitGreen(ring, facing, size.w, size.h), [ring, facing, size.w, size.h]);
  const backdrop = useBackdrop(view, size.w, size.h);

  const place = (e: PointerEvent<SVGSVGElement>): XY => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary) return;
    touch.current = { start: place(e), flag: flag && view.toScreen(flag), moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  /** Dragging anywhere moves the flag by the same amount, so his finger never has to cover it. */
  const spotFor = (e: PointerEvent<SVGSVGElement>): LatLon | null => {
    const t = touch.current;
    if (!t || !e.isPrimary) return null;
    const now = place(e);
    const [dx, dy] = [now.x - t.start.x, now.y - t.start.y];
    if (Math.hypot(dx, dy) >= TAP_PX) t.moved = true;
    const spot = view.toMap(t.moved && t.flag ? { x: t.flag.x + dx, y: t.flag.y + dy } : now);
    return inside(spot) ? spot : null;
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const spot = spotFor(e);
    // Past the edge of the green, the flag stays at the last place that was on it.
    if (spot && touch.current?.moved) setMoving(spot);
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    if (!touch.current || !e.isPrimary) return;
    const spot = spotFor(e) ?? moving;
    touch.current = null;
    setMoving(null);
    if (spot) setFlag(roundId, number, spot);
  };

  const shown = moving ?? flag;
  const tilt = slopes?.greens[number];
  const downhill = tilt && tilt.percent >= 1 ? ((tilt.downhillDeg - facing) * Math.PI) / 180 : null;
  const center = view.toScreen(middle);
  const yards = me && shown && !inside(me) ? Math.round(distanceYards(me, shown)) : null;

  return (
    <Sheet title={`Hole ${number} green`} onClose={onClose}>
      <p className="gs-to">
        {shown ? (
          yards === null ? (
            'Your flag spot is saved for this round.'
          ) : (
            <>
              <b className="big">{yards}</b> yd to your flag spot{roughYards !== null && `, ±${roughYards} yd`}
            </>
          )
        ) : (
          'Tap where you see the flag.'
        )}
      </p>
      <div className={`hm-picture gs-map ${backdrop.shown ? 'photo' : ''}`} ref={box}>
        {size.w > 0 && size.h > 0 && (
          <svg
            width={size.w}
            height={size.h}
            role="img"
            aria-label={`Green of hole ${number}. Tap to set the flag.`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => {
              touch.current = null;
              setMoving(null);
            }}
          >
            <Ground course={course} view={view} backdrop={backdrop} />
            {downhill !== null && (
              <g className="gs-slope" transform={`translate(${center.x} ${center.y}) rotate(${(downhill * 180) / Math.PI})`}>
                <path className="edge" d="M0,70V-70M-20,-48L0,-70 20,-48" />
                <path d="M0,70V-70M-20,-48L0,-70 20,-48" />
              </g>
            )}
            {downhill !== null &&
              ([['Low', 1], ['High', -1]] as const).map(([word, way]) => (
                <text key={word} className="gs-word" x={center.x + Math.sin(downhill) * 96 * way} y={center.y - Math.cos(downhill) * 96 * way + 7}>
                  {word}
                </text>
              ))}
            {shown && <FlagMark at={view.toScreen(shown)} big />}
          </svg>
        )}
        <Credit backdrop={backdrop} />
      </div>
      <p className="gs-front muted">{shown ? 'Drag to move it. The front is at the bottom.' : 'The front of the green is at the bottom.'}</p>
      <div className="gs-text">
        {tilt ? (
          <>
            <b>{describeTilt(tilt, facing)}</b>
            <span className="muted">Overall slope from government height data. It doesn't show how a putt breaks, and a rebuilt green could differ.</span>
          </>
        ) : tilt === null ? (
          <>
            <b>Can't tell which way this green slopes.</b>
            <span className="muted">The height data is too coarse here, or the green falls more than one way.</span>
          </>
        ) : (
          <>
            <b>Slope not downloaded yet.</b>
            <span className="muted">It downloads by itself in the main menu when you have signal.</span>
          </>
        )}
      </div>
      <div className="row">
        {flag && (
          <button className="btn" onClick={() => setFlag(roundId, number, null)}>
            Remove flag
          </button>
        )}
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
