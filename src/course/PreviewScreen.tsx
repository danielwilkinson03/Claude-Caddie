// Looking at a course before playing it: the whole course, then each hole with its distances, hazards and a plan.
// Works anywhere and without signal, because everything is measured on the saved map.

import { useMemo, useState } from 'react';
import { GamePlan, HolePlanButton } from '../claude/AdviceViews';
import { useAdviser } from '../clubs/advice';
import { bagOf, clubDistance, isPutter, lengthsByClub } from '../clubs/clubs';
import { REACH_YD } from '../clubs/misses';
import { describeAdvice, describeUnchecked } from '../clubs/trouble';
import { store, useDoc, useList } from '../storage/store';
import type { HoleInfo, HolePlan, LatLon } from '../types';
import { useBack } from '../ui/back';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { measureHole } from './distances';
import { dist, nearestOnLine } from './geo';
import type { XY } from './geo';
import { HoleHistoryButton, useCourseHistory } from './HoleHistory';
import { averageOf } from './history';
import { markOf, useNotes, withNotes } from './notes';
import type { Course, CourseHole } from './osm';
import { Credit, GreenNumbers, Ground, HazardList, pathOf, useSize } from './picture';
import { useBackdrop } from './photos';
import { greenMiddle, legsOf, MAX_SPOTS, pickedTee, planId, teesFor } from './plan';
import { PlanMap } from './PlanMap';
import './preview.css';
import { summarise, useCourse, usePropertyHoles } from './saved';
import { fitCourse } from './view';

const NO_SPOTS: LatLon[] = [];

/** One downloaded course: all of it first, then hole by hole. */
export function CoursePreview({ courseId, onBack }: { courseId: string; onBack: () => void }) {
  const [hole, setHole] = useState<number | null>(null);
  const course = useCourse(courseId);
  const notes = useNotes(courseId);
  const holes = useMemo(() => (course ? withNotes(summarise(course), notes).holes : []), [course, notes]);
  if (!course)
    return (
      <Screen title="Preview" onBack={onBack}>
        <p className="notice">There's no map of this course on the phone.</p>
      </Screen>
    );
  const info = holes.find((h) => h.number === hole);
  if (!info) return <Overview course={course} holes={holes} onHole={setHole} onBack={onBack} />;
  return <HolePreview key={info.number} course={course} holes={holes} info={info} onHole={setHole} />;
}

function Overview({ course, holes, onHole, onBack }: { course: Course; holes: HoleInfo[]; onHole: (n: number) => void; onBack: () => void }) {
  const [box, size] = useSize();
  const history = useCourseHistory(course.id);
  const view = useMemo(() => fitCourse(course, size.w, size.h), [course, size.w, size.h]);
  const backdrop = useBackdrop(view, size.w, size.h);
  // A nine played twice has two numbers on each hole.
  const drawn = course.holes.flatMap((h) => {
    const numbers = course.holes.filter((o) => o.wayId === h.wayId).map((o) => o.number);
    return h.line && numbers[0] === h.number ? [{ number: h.number, label: numbers.join('/'), line: h.line }] : [];
  });
  return (
    <Screen title={course.name} onBack={onBack}>
      <div className={`hm-picture pv-course ${backdrop.shown ? 'photo' : ''}`} ref={box}>
        {size.w > 0 && size.h > 0 && (
          <svg
            width={size.w}
            height={size.h}
            role="img"
            aria-label="Map of the course. Tap a hole to open it."
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const p = { x: e.clientX - r.left, y: e.clientY - r.top };
              const nearest = (away: (line: XY[]) => number, within: number) =>
                drawn
                  .map((h) => ({ number: h.number, away: away(h.line.map(view.toScreen)) }))
                  .filter((h) => h.away < within)
                  .sort((a, b) => a.away - b.away)[0];
              // A number comes first, because the hole before often ends right beside it.
              const hit = nearest((line) => dist(p, line[0]!), 22) ?? nearest((line) => nearestOnLine(p, line).away, 40);
              if (hit) onHole(hit.number);
            }}
          >
            <Ground course={course} view={view} backdrop={backdrop} />
            {drawn.map((h) => (
              <path key={h.number} className="pv-hole" d={pathOf(view, h.line)} />
            ))}
            {drawn.map((h) => {
              const tee = view.toScreen(h.line[0]!);
              return (
                <g key={h.number} className="pv-number">
                  <circle cx={tee.x} cy={tee.y} r={h.label.includes('/') ? 19 : 12} />
                  <text x={tee.x} y={tee.y + 5}>
                    {h.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        <Credit backdrop={backdrop}> · north is up</Credit>
      </div>
      <p className="muted">Each number is at the tee. Tap a hole to look at it and plan your shots.</p>
      <GamePlan courseId={course.id} name={course.name} />
      <div className="card-grid">
        {holes.map((h) => (
          <button key={h.number} className="card-hole" aria-label={`Hole ${h.number}, par ${h.par}`} onClick={() => onHole(h.number)}>
            <b>{h.number}</b>
            <small className="pv-par">Par {h.par}</small>
            {history(h.number).length > 0 && <small className="pv-par">avg {averageOf(history(h.number)).toFixed(1)}</small>}
          </button>
        ))}
      </div>
    </Screen>
  );
}

function HolePreview({ course, holes, info, onHole }: { course: Course; holes: HoleInfo[]; info: HoleInfo; onHole: (n: number | null) => void }) {
  useBack(() => onHole(null));
  const index = holes.indexOf(info);
  const step = (by: -1 | 1) => {
    const next = holes[index + by];
    if (next) onHole(next.number);
  };
  const hole = course.holes.find((h) => h.number === info.number);
  return (
    <main className="round">
      <header className="round-head">
        <button className="btn step" aria-label="Previous hole" disabled={index === 0} onClick={() => step(-1)}>
          <Icon name="back" />
        </button>
        <div className="hole-name">
          <b>Hole {info.number}</b>
          <span>
            Par {info.par}
            {info.strokeIndex ? ` · Hcp ${info.strokeIndex}` : ''}
          </span>
        </div>
        <button className="btn step" aria-label="Next hole" disabled={index === holes.length - 1} onClick={() => step(1)}>
          <Icon name="next" />
        </button>
        <button className="btn pv-all" onClick={() => onHole(null)}>
          All holes
        </button>
      </header>
      <HolePlanButton courseId={course.id} hole={info.number} />
      {hole?.line ? (
        <Planner course={course} hole={hole} line={hole.line} onStep={step} />
      ) : (
        <>
          <HoleHistoryButton courseId={course.id} hole={info.number} />
          <p className="hm-status">Hole {info.number} isn't on the map, so there is nothing to show for it.</p>
        </>
      )}
    </main>
  );
}

function Planner({ course, hole, line, onStep }: { course: Course; hole: CourseHole; line: NonNullable<CourseHole['line']>; onStep: (by: -1 | 1) => void }) {
  const id = planId(course, hole);
  const neighbours = usePropertyHoles(course.id);
  const plan = useDoc('holePlans', id);
  const notes = useNotes(course.id);
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const lengths = useMemo(() => lengthsByClub(rounds), [rounds]);
  /** Which planned shot the numbers are for. */
  const [shot, setShot] = useState(0);

  const mark = hole.green ? null : markOf(notes, hole.number);
  const tees = useMemo(() => teesFor(course, hole, mark, neighbours), [course, hole, mark, neighbours]);
  const tee = pickedTee(tees, plan?.tee ?? null)!;
  const spots = plan?.spots ?? NO_SPOTS;
  const green = greenMiddle(hole, mark);
  const legs = legsOf(tee.at, spots, green);
  const chosen = Math.min(shot, spots.length);
  const from = chosen ? spots[chosen - 1]! : tee.at;
  const measured = useMemo(() => measureHole(from, course, hole, mark), [from, course, hole, mark]);

  const save = (change: Partial<HolePlan>) => {
    const next = { id, tee: null, spots: [], ...store.get('holePlans', id), ...change, ...(change.spots && { savedAt: Date.now() }) };
    void (next.tee || next.spots.length ? store.put('holePlans', id, next) : store.delete('holePlans', id));
  };
  const known = bagOf(clubs).filter((c) => !isPutter(c)).flatMap((c) => clubDistance(c, lengths)?.yards ?? []);
  const advise = useAdviser(course, hole, green);
  /** Each planned shot goes for its own spot, and the last one for the green. */
  const advice = useMemo(
    () => legs.map((leg, i) => advise(leg.from, i < spots.length ? { target: leg.to } : {})),
    // The legs are worked out again on every draw, but only change with these.
    [advise, tee.at, spots, green],
  );
  const clubFor = (yards: number, i: number): string => {
    if (!known.length) return 'No club yet';
    if (yards > Math.max(...known) + REACH_YD) return 'Too far';
    if (yards < Math.min(...known) - REACH_YD) return 'Part shot';
    return advice[i]?.club.name ?? 'No club yet';
  };
  const shown = advice[chosen];

  return (
    <>
      {tees.length > 1 ? (
        <div className="row pv-tees" role="group" aria-label="Tee">
          <span className="label">Tee</span>
          {tees.map((t, i) => (
            <button
              key={i}
              className={`btn ${t === tee ? 'on' : ''}`}
              aria-pressed={t === tee}
              aria-label={`Tee at ${t.yards} yards`}
              onClick={() => save({ tee: i === 0 ? null : t.at })}
            >
              {t.yards} yd
            </button>
          ))}
        </div>
      ) : null}
      <div className="row pv-from">
        <p>
          <b>{chosen ? `From spot ${chosen}` : 'From the tee'}</b>
          {!chosen && ` · hole is ${tee.yards} yd ${hole.fromPhoto ? 'on the photo' : 'on the map'}`}
        </p>
        <HoleHistoryButton courseId={course.id} hole={hole.number} />
      </div>
      {green ? <GreenNumbers green={measured.green} marked={!hole.green} fromPhoto={hole.fromPhoto} unchecked={hole.unchecked} /> : <p className="hm-status">This green isn't on the map, so there are no green distances.</p>}
      <div className="hm-body">
        <PlanMap
          course={course}
          hole={hole}
          line={line}
          mark={mark}
          tees={tees}
          tee={tee.at}
          green={green}
          spots={spots}
          hazards={measured.hazards}
          onSpots={(next) => save({ spots: next })}
          onSwipe={onStep}
        />
        <HazardList hazards={measured.hazards} />
      </div>
      {legs.length > 0 && (
        <div className="row pv-shots" role="group" aria-label="Planned shots">
          {legs.map((leg, i) => (
            <button key={i} className={`btn ${i === chosen ? 'on' : ''}`} aria-pressed={i === chosen} onClick={() => setShot(i)}>
              <small>{i < spots.length ? `To spot ${i + 1}` : 'To green'}</small>
              {leg.yards}
              <small>{clubFor(leg.yards, i)}</small>
            </button>
          ))}
        </div>
      )}
      {shown && (
        <p className="pv-advice">
          {/* When the green is out of reach, its button can't name a club. */}
          {(shown.aim?.kind === 'line' || shown.insteadOf) && <b>Hit {shown.club.name}. </b>}
          {[describeAdvice(shown), describeUnchecked(shown)].filter(Boolean).join(' ')}
        </p>
      )}
      <div className="row pv-foot">
        <p className="muted">
          {spots.length === 0 ? 'Tap the map where you want your shot to finish. ' : spots.length < MAX_SPOTS ? 'Tap to add, drag to move. ' : 'Drag a spot to move it. '}
          {spots.length === 0 && 'Tee markers move from day to day. '}
          {hole.fromPhoto ? 'Measured from where it was placed on the photo, so it can be a few yards off, and without wind or hills.' : 'Measured on the map, without wind or hills.'}
        </p>
        {spots.length > 0 && (
          <button className="btn" onClick={() => save({ spots: spots.slice(0, -1) })}>
            Remove spot {spots.length}
          </button>
        )}
      </div>
    </>
  );
}
