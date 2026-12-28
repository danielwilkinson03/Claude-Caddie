import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GpsFix, LatLon, Shot } from '../types';
import './course.css';
import { judgeGps, markedGreen, measureHole, pickHazards } from './distances';
import type { GpsState as GpsQuality, GreenDistances, HoleDistances } from './distances';
import { distanceYards } from './geo';
import { GreenMark } from './GreenMark';
import { hazardName } from './holeDistances';
import { markOf, useNotes } from './notes';
import type { Course, CourseHole, FeatureKind } from './osm';
import { useCourse } from './saved';
import { fitHole } from './view';

export interface HoleMapProps {
  courseId: string | null;
  hole: number;
  position: GpsFix | null;
  shots: Shot[];
  /**
   * Yards to the middle of the green, or null when it can't be measured. Drives the club suggestion. Pass it only
   * while the hole is being played, because it also turns on marking the green.
   */
  onTargetYards?: (yards: number | null) => void;
}

const MAX_HAZARDS = 4;
const MOVED_ON_YD = 30;
/** Painted in this order, so greens and sand sit on top of fairways. */
const LAYERS: FeatureKind[] = ['fairway', 'water', 'tee', 'green', 'bunker'];

export function HoleMap(props: HoleMapProps) {
  const { courseId, onTargetYards } = props;
  const course = useCourse(courseId);
  const notes = useNotes(courseId);
  const hole = course?.holes.find((h) => h.number === props.hole);
  const mark = markOf(notes, props.hole);
  const gps = judgeGps(props.position, Date.now());
  const me = props.position && (gps.state === 'good' || gps.state === 'rough') ? props.position : null;
  const mapped = !!course && !!hole?.line;
  const measured = useMemo((): HoleDistances | null => {
    if (!me) return null;
    if (course && hole?.line) return measureHole(me, course, hole, mark);
    const green = mark && markedGreen(me, mark);
    return { away: !!mark && !green, green, hazards: [] };
  }, [me, course, hole, mark]);
  const green = measured?.green ?? null;

  // Only a good position is used to suggest a club.
  const target = gps.state === 'good' && green ? green.center : null;
  useEffect(() => onTargetYards?.(target), [target, onTargetYards]);

  let status: string | null = null;
  if (!mapped && !mark)
    status = course ? `Hole ${props.hole} isn't on the map, so there are no distances for it.` : 'No map for this course, so no distances to the green.';
  else if (!hole?.green && !mark) status = "This green isn't on the map, so there are no green distances.";
  else if (measured?.away) status = "You're not near this hole, so there are no distances.";
  else if (gps.state === 'useless') status = 'GPS is too weak for distances.';

  // A course without a map is only known by its notes, so there must be some to add to.
  const canMark = !!onTargetYards && !!courseId && (!!course || !!notes) && !hole?.green;

  return (
    <div className="hm">
      {status ? <p className="hm-status">{status}</p> : <GreenNumbers green={green} gps={gps} marked={!hole?.green} />}
      {canMark && (
        <GreenMark
          courseId={courseId}
          courseName={course?.name ?? notes!.name}
          hole={props.hole}
          mark={mark}
          end={hole?.line?.at(-1) ?? null}
        />
      )}
      {mapped && (
        <MappedHole
          course={course}
          hole={hole}
          line={hole.line!}
          mark={hole.green ? null : mark}
          me={measured?.away ? null : me}
          shots={props.shots}
          hazards={pickHazards(measured?.hazards ?? [], MAX_HAZARDS, green?.center ?? null)}
        />
      )}
    </div>
  );
}

function GreenNumbers({ green, gps, marked }: { green: GreenDistances | null; gps: GpsQuality; marked: boolean }) {
  const rough = gps.state === 'rough';
  const center = green?.onGreen ? 'On the green' : rough ? `Center, ±${gps.yards} yd` : marked ? 'Center, your mark' : 'Center';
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
    </div>
  );
}

function MappedHole(props: PictureProps) {
  const { hazards } = props;
  return (
    <div className="hm-body">
      <HolePicture {...props} />
      {hazards.length > 0 && (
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
      )}
    </div>
  );
}

interface PictureProps {
  course: Course;
  hole: CourseHole;
  line: LatLon[];
  /** Middle of the green he marked, when the map has no green. */
  mark: LatLon | null;
  me: GpsFix | null;
  shots: Shot[];
  hazards: ReturnType<typeof pickHazards>;
}

function HolePicture({ course, hole, line, mark, me, shots, hazards }: PictureProps) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tapped, setTapped] = useState<{ spot: LatLon; from: LatLon | null } | null>(null);
  // Once he walks on, the spot he measured no longer matters.
  const stale = !!tapped?.from && !!me && distanceYards(tapped.from, me) > MOVED_ON_YD;
  const aim = tapped && !stale ? tapped.spot : null;
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const view = useMemo(() => {
    // Looking back at a hole, every shot belongs in the picture. While playing, what is left of the hole matters more.
    const ends = me ? [] : shots.flatMap((s) => [s.start, s.end]).filter((p) => p !== null);
    return fitHole(line, hole.green, me, size.w, size.h, ends, mark);
  }, [line, hole.green, me, shots, size.w, size.h, mark]);
  const path = (points: LatLon[], close: boolean) => {
    const d = points.map((p) => view.toScreen(p)).map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`);
    return `M${d.join('L')}${close ? 'Z' : ''}`;
  };
  const shapes = useMemo(
    () =>
      LAYERS.map((kind) => {
        const all = course.features.filter((f) => f.kind === kind && view.shows(f));
        return (
          <g key={kind} className={`hm-${kind}`}>
            {all.map((f) => (
              <g key={f.id}>
                {f.rings.length > 0 && <path d={f.rings.map((r) => path(r, true)).join('')} />}
                {f.lines.length > 0 && <path className="open" d={f.lines.map((l) => path(l, false)).join('')} />}
              </g>
            ))}
          </g>
        );
      }),
    [course, view],
  );

  const pin = view.greenCenter;
  const at = (p: LatLon) => view.toScreen(p);
  const mine = me && at(me);
  const goal = pin && at(pin);
  const aimed = aim && at(aim);
  // Keeps labels on screen when the point is near an edge.
  const label = (p: { x: number; y: number }) => ({
    x: Math.min(size.w - 58, Math.max(58, p.x)),
    y: p.y < 70 ? p.y + 40 : p.y - 26,
  });

  return (
    <div className="hm-picture" ref={box}>
      {size.w > 0 && size.h > 0 && (
        <svg
          width={size.w}
          height={size.h}
          role="img"
          aria-label={`Map of hole ${hole.number}. Tap to measure to a spot.`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - r.left;
            const y = e.clientY - r.top;
            setTapped(aimed && Math.hypot(aimed.x - x, aimed.y - y) < 28 ? null : { spot: view.toMap({ x, y }), from: me });
          }}
        >
          {shapes}
          {!(mine && goal) && <path className="hm-line" d={path(line, false)} />}
          {mine && goal && (
            <path className="hm-line" d={`M${mine.x},${mine.y}${aimed ? `L${aimed.x},${aimed.y}` : ''}L${goal.x},${goal.y}`} />
          )}
          {!mine && aimed && goal && <path className="hm-line" d={`M${aimed.x},${aimed.y}L${goal.x},${goal.y}`} />}
          {shots.map((s) => {
            const a = s.start && at(s.start);
            const b = s.end && at(s.end);
            return (
              <g key={s.id} className="hm-shot">
                {a && b && <path d={`M${a.x},${a.y}L${b.x},${b.y}`} />}
                {a && <circle cx={a.x} cy={a.y} r={5} />}
                {b && <circle cx={b.x} cy={b.y} r={5} />}
              </g>
            );
          })}
          {goal && <circle className="hm-pin" cx={goal.x} cy={goal.y} r={5} />}
          {hazards.map((h, i) => {
            const p = at(h.at);
            return (
              <g key={i} className={`hm-badge ${h.kind}`}>
                <circle cx={p.x} cy={p.y} r={11} />
                <text x={p.x} y={p.y + 5}>
                  {i + 1}
                </text>
              </g>
            );
          })}
          {mine && me && (
            <g className="hm-me">
              <circle className="blur" cx={mine.x} cy={mine.y} r={Math.max(9, me.accuracyM * view.scale)} />
              <circle cx={mine.x} cy={mine.y} r={9} />
            </g>
          )}
          {aim && aimed && (
            <g className="hm-aim">
              <circle cx={aimed.x} cy={aimed.y} r={13} />
              <circle className="dot" cx={aimed.x} cy={aimed.y} r={2.5} />
              <text {...label(aimed)}>
                {me && <tspan>{Math.round(distanceYards(me, aim))}</tspan>}
                {pin && (
                  <tspan className="rest" x={label(aimed).x} dy={me ? 20 : 0}>
                    {Math.round(distanceYards(aim, pin))} to center
                  </tspan>
                )}
              </text>
            </g>
          )}
        </svg>
      )}
      <span className="hm-credit">© OpenStreetMap</span>
    </div>
  );
}
