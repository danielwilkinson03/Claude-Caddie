import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { useDoc } from '../storage/store';
import type { GpsFix, LatLon, Shot } from '../types';
import './course.css';
import { judgeGps, markedGreen, measureHole, pickHazards } from './distances';
import type { HoleDistances } from './distances';
import { distanceYards } from './geo';
import { GreenMark } from './GreenMark';
import { ClubLines, MapTools } from './MapTools';
import { markOf, useNotes } from './notes';
import type { Course, CourseHole } from './osm';
import { Credit, FlagMark, GreenNumbers, Ground, HazardBadges, HazardList, pathOf, useSize } from './picture';
import { useBackdrop } from './photos';
import { greenMiddle, planId, spotsAhead } from './plan';
import type { PlannedSpot } from './plan';
import './preview.css';
import { useCourse } from './saved';
import { useRemembered } from '../ui/remember';
import { fitHole } from './view';
import type { Covered } from './view';

export interface HoleMapProps {
  /** The round being played, for saving where the flag is. Without it the map tools are left out. */
  roundId?: string;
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
/** The panel of buttons rises this far over the bottom of the map. */
const DOCK_PX = 28;
const NO_SPOTS: PlannedSpot[] = [];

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
  // The plan is only for playing the hole, not for looking back at it.
  const plan = useDoc('holePlans', onTargetYards && course && hole?.line ? planId(course, hole) : null);
  const here = measured?.away ? null : me;
  // When GPS drops out, spots he has already passed must not come back.
  const [lastHere, setLastHere] = useState(here);
  if (here && here !== lastHere) setLastHere(here);
  const known = here ?? lastHere;
  const planned = useMemo(() => (hole?.line && plan ? spotsAhead(hole.line, known, plan.spots) : NO_SPOTS), [hole, known, plan]);

  const flag = useDoc('rounds', props.roundId ?? null)?.flags?.[props.hole] ?? null;
  const [lines, setLines] = useRemembered('clubLines', false);
  const showLines = lines && !!props.roundId && mapped;

  // Only a good position is used to suggest a club.
  const target = gps.state === 'good' && green ? green.center : null;
  useEffect(() => onTargetYards?.(target), [target, onTargetYards]);

  let status: string | null = null;
  if (!mapped && !mark)
    status = course ? `Hole ${props.hole} isn't on the map, so there are no distances for it.` : 'No map for this course, so no distances to the green.';
  else if (!hole?.green && !mark) status = "This green isn't on the map, so there are no green distances.";
  else if (measured?.away) status = "You're not near this hole, so there are no distances.";
  else if (gps.state === 'useless') status = 'GPS is too weak for distances.';
  const note = !status && showLines && gps.state !== 'good' ? 'Club lines need a better GPS position.' : null;

  // A course without a map is only known by its notes, so there must be some to add to.
  const canMark = !!onTargetYards && !!courseId && (!!course || !!notes) && !hole?.green;

  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const hazards = mapped ? pickHazards(measured?.hazards ?? [], MAX_HAZARDS, green?.center ?? null) : [];

  return (
    <div className="hm">
      {mapped && (
        <HolePicture
          course={course}
          hole={hole}
          line={hole.line!}
          mark={hole.green ? null : mark}
          me={here}
          planned={planned}
          sure={gps.state === 'good'}
          shots={props.shots}
          hazards={hazards}
          panel={panel}
          flag={flag}
          lines={showLines}
        />
      )}
      <div className="hm-over">
        {status && <p className="hm-status">{status}</p>}
        {note && <p className="hm-status">{note}</p>}
        {canMark && (
          <GreenMark
            courseId={courseId}
            courseName={course?.name ?? notes!.name}
            hole={props.hole}
            mark={mark}
            end={hole?.line?.at(-1) ?? null}
          />
        )}
        <div className="hm-panel" ref={setPanel}>
          {!status && <GreenNumbers green={green} roughYards={gps.state === 'rough' ? gps.yards : null} marked={!hole?.green} fromPhoto={hole?.fromPhoto} unchecked={hole?.unchecked} flag={flag && here && green && !green.onGreen ? Math.round(distanceYards(here, flag)) : null} />}
          <HazardList hazards={hazards} />
        </div>
        {props.roundId && (mapped || mark) && (
          <MapTools
            roundId={props.roundId}
            course={course}
            hole={hole}
            number={props.hole}
            me={here}
            roughYards={gps.state === 'rough' ? gps.yards : null}
            flag={flag}
            middle={(hole && greenMiddle(hole, mark)) ?? mark}
            lines={lines}
            onLines={setLines}
          />
        )}
      </div>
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
  /** Spots still to come from the plan he made in the course preview. */
  planned: PlannedSpot[];
  /** The position is good enough to show the distance to a planned spot. */
  sure: boolean;
  hazards: ReturnType<typeof pickHazards>;
  /** Where he put the flag. */
  flag: LatLon | null;
  /** Show how far each club goes. */
  lines: boolean;
  /** The numbers over the left of the map. */
  panel: HTMLElement | null;
}

/**
 * The part of the map under the hole's name and the numbers, which is nothing where those are hidden, and how many of
 * the hazards there was room to list.
 */
function useOverlay(box: RefObject<HTMLDivElement | null>, panel: HTMLElement | null, hazards: number) {
  const [{ top, left, listed }, setOverlay] = useState({ top: 0, left: 0, listed: hazards });
  useLayoutEffect(() => {
    const picture = box.current!;
    if (!panel) return;
    const read = () => {
      if (!panel.getClientRects().length) return setOverlay({ top: 0, left: 0, listed: hazards });
      const map = picture.getBoundingClientRect();
      const over = panel.getBoundingClientRect();
      const list = panel.querySelector('.hm-hazards')?.getBoundingClientRect();
      // In a short window the numbers are a bar across the top instead of a column.
      const bar = over.width > map.width / 2 ? panel.querySelector('.hm-green')?.getBoundingClientRect() : undefined;
      const left = bar ? list?.right : over.width ? over.right : undefined;
      setOverlay({
        top: (bar ? bar.bottom : over.top) - map.top,
        left: left === undefined ? 0 : left - map.left,
        // Those that don't fit move to a second column, out of sight.
        listed: list ? [...panel.querySelectorAll('.hm-hazards li')].filter((li) => li.getBoundingClientRect().left < list.right - 1).length : 0,
      });
    };
    read();
    // The panel fills the height below the hole's name, so it changes size with anything that appears above it.
    const watch = new ResizeObserver(read);
    watch.observe(picture);
    watch.observe(panel);
    return () => watch.disconnect();
  }, [box, panel, hazards]);
  const covered = useMemo((): Covered => ({ top, left, right: 0, bottom: top ? DOCK_PX : 0 }), [top, left]);
  return { covered, listed };
}

function HolePicture({ course, hole, line, mark, me, shots, planned, sure, hazards, panel, flag, lines }: PictureProps) {
  const [box, size] = useSize();
  const { covered, listed } = useOverlay(box, panel, hazards.length);
  const [tapped, setTapped] = useState<{ spot: LatLon; from: LatLon | null } | null>(null);
  // Once he walks on, the spot he measured no longer matters.
  const stale = !!tapped?.from && !!me && distanceYards(tapped.from, me) > MOVED_ON_YD;
  const aim = tapped && !stale ? tapped.spot : null;

  const view = useMemo(() => {
    // Looking back at a hole, every shot belongs in the picture. While playing, what is left of the hole matters more.
    const ends = me ? [] : shots.flatMap((s) => [s.start, s.end]).filter((p) => p !== null);
    return fitHole(line, hole.green, me, size.w, size.h, [...ends, ...planned.map((s) => s.at)], mark, covered);
  }, [line, hole.green, me, shots, planned, size.w, size.h, mark, covered]);
  const backdrop = useBackdrop(view, size.w, size.h);
  const pin = flag ?? view.greenCenter;
  const at = (p: LatLon) => view.toScreen(p);
  const mine = me && at(me);
  const goal = pin && at(pin);
  const aimed = aim && at(aim);
  // Keeps labels in sight when the point is near an edge.
  const half = flag ? 72 : 58;
  const label = (p: { x: number; y: number }) => ({
    x: Math.min(size.w - half, Math.max(covered.left + half, p.x)),
    y: p.y < covered.top + 70 ? p.y + 40 : p.y - 26,
  });

  return (
    <div className={`hm-picture ${backdrop.shown ? 'photo' : ''}`} ref={box}>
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
          <Ground course={course} view={view} backdrop={backdrop} />
          {!(mine && goal) && <path className="hm-line" d={pathOf(view, line)} />}
          {mine && goal && (
            <path className="hm-line" d={pathOf(view, [me, ...(aim ? [aim] : planned.map((s) => s.at)), pin])} />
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
          {goal && (flag ? <FlagMark at={goal} /> : <circle className="hm-pin" cx={goal.x} cy={goal.y} r={5} />)}
          <HazardBadges hazards={hazards.slice(0, listed)} view={view} />
          {lines && sure && me && <ClubLines me={me} line={line} green={view.greenCenter} view={view} width={size.w} />}
          {planned.map(({ at: spot, number }, i) => {
            const p = at(spot);
            return (
              <g key={number} className="pv-spot">
                <circle cx={p.x} cy={p.y} r={13} />
                <text x={p.x} y={p.y + 6}>
                  {number}
                </text>
                {i === 0 && me && sure && !aim && (
                  // Club names are on the right, so the number moves to the left of the spot when there is room.
                  <text className="pv-leg" {...(lines && p.x - 60 > covered.left ? { x: p.x - 38, y: p.y + 6 } : label(p))}>
                    {Math.round(distanceYards(me, spot))}
                  </text>
                )}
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
                    {Math.round(distanceYards(aim, pin))} to {flag ? 'flag spot' : 'center'}
                  </tspan>
                )}
              </text>
            </g>
          )}
        </svg>
      )}
      <Credit backdrop={backdrop} />
    </div>
  );
}
