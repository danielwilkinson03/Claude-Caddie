import { bagOf, clubDistance, isPutter, lengthsByClub, type ClubDistance } from '../clubs/clubs';
import { measureHole } from '../course/distances';
import { densify, dist, distanceYards, progress, projectionAt, YARDS_PER_METRE } from '../course/geo';
import { hazardName } from '../course/holeDistances';
import { markOf, withNotes } from '../course/notes';
import type { Course, CourseHole } from '../course/osm';
import { greenMiddle, legsOf, pickedTee, planId, teesFor } from '../course/plan';
import { coursesIn, getCourse, propertyId, sameHole, summarise } from '../course/saved';
import type { SavedCourse } from '../course/download';
import { finishedRounds, playedHoles, scoring } from '../stats/stats';
import { store } from '../storage/store';
import type { Club, CourseNotes, HolePlan, LatLon, Round } from '../types';
import { clubStats } from './gameData';

// What Claude needs to plan a round before it starts. Every distance is worked out here, from the tee on the saved map.

/** A club that leaves less than this is as good as reaching the green, so there is nothing to plan after it. */
const LEAVES_SOMETHING_YD = 30;
/** His longest few clubs are the choice on a tee. */
const TEE_CLUBS = 6;

interface HoleOnMap {
  tee: LatLon;
  line: LatLon[];
  green: LatLon | null;
  facts: object;
}

/** The slow part: everything measured on the map for one hole. */
function holeOnMap(course: Course, hole: CourseHole, neighbours: CourseHole[], notes: CourseNotes | undefined, plan: HolePlan | undefined): HoleOnMap | null {
  if (!hole.line) return null;
  const mark = hole.green ? null : markOf(notes, hole.number);
  const tee = pickedTee(teesFor(course, hole, mark, neighbours), plan?.tee ?? null)!;
  const green = greenMiddle(hole, mark);
  const { green: toGreen, hazards } = measureHole(tee.at, course, hole, mark);
  const spots = plan?.spots ?? [];
  return {
    tee: tee.at,
    line: hole.line,
    green,
    facts: {
      holeLengthYards: tee.yards,
      greenFromTeeYards: toGreen && { front: toGreen.front, center: toGreen.center, back: toGreen.back },
      hazardsFromTee: hazards.map((h) => ({ name: hazardName(h), reachYards: h.reach, clearYards: h.carry })),
      ...(spots.length > 0 && { hisPlannedShotsYards: legsOf(tee.at, spots, green).map((leg) => leg.yards) }),
    },
  };
}

/** What is left to the middle of the green after a club goes its usual distance along the hole. */
function teeShots({ tee, line, green }: HoleOnMap, clubs: ClubDistance[]) {
  if (!green) return [];
  const flat = projectionAt(tee);
  const start = { x: 0, y: 0 };
  const path = [...line.slice(0, -1).map(flat.toXY), flat.toXY(green)];
  const ahead = densify(path, 1).filter((p) => progress(p, path) > progress(start, path));
  return clubs.flatMap(({ club, yards }) => {
    const lands = ahead.find((p) => dist(start, p) * YARDS_PER_METRE >= yards);
    const leaves = lands ? Math.round(distanceYards(flat.toLatLon(lands), green)) : 0;
    return leaves >= LEAVES_SOMETHING_YD ? [{ club: club.name, usualYards: yards, leavesAboutYards: leaves }] : [];
  });
}

function history(rounds: Round[], courseId: string, hole: number) {
  // The same hole can be listed under several courses, such as a nine and all 18 holes.
  const places = sameHole(courseId, '', hole);
  const played = finishedRounds(rounds).flatMap((r) =>
    playedHoles(r).filter((h) => places.some((p) => p.id === r.courseId && p.hole === h.number)),
  );
  if (!played.length) return { timesPlayed: 0 };
  const { penalties, averagePuttsPerHole, fairwaysRecorded, fairwaysHit, fairwaysMissedLeft, fairwaysMissedRight } = scoring(played);
  return {
    timesPlayed: played.length,
    averageStrokes: Math.round((played.reduce((sum, h) => sum + h.strokes, 0) / played.length) * 10) / 10,
    bestStrokes: Math.min(...played.map((h) => h.strokes)),
    penalties,
    averagePutts: averagePuttsPerHole,
    ...(fairwaysRecorded > 0 && { fairwaysRecorded, fairwaysHit, fairwaysMissedLeft, fairwaysMissedRight }),
  };
}

export interface CourseInputs {
  course: Course;
  /** Every hole on the property, so that another hole's tee isn't taken for this one's. */
  neighbours: CourseHole[];
  notes: CourseNotes | undefined;
  /** By hole, in the order of `course.holes`. */
  plans: (HolePlan | undefined)[];
}

/** Measuring a whole course takes a moment, and it is asked for after every shot he marks, so the last one is kept. */
let last: { inputs: CourseInputs; holes: (HoleOnMap | null)[] } | null = null;
function measured(inputs: CourseInputs): (HoleOnMap | null)[] {
  const same =
    last &&
    last.inputs.course === inputs.course &&
    last.inputs.notes === inputs.notes &&
    inputs.plans.every((p, i) => p === last!.inputs.plans[i]);
  if (!same) {
    const { course, neighbours, notes, plans } = inputs;
    last = { inputs, holes: course.holes.map((h, i) => holeOnMap(course, h, neighbours, notes, plans[i])) };
  }
  return last!.holes;
}

export function describeCourse(inputs: CourseInputs, rounds: Round[], clubs: Club[]) {
  const { course, notes } = inputs;
  const { holes } = withNotes(summarise(course), notes);
  const onMap = measured(inputs);
  const lengths = lengthsByClub(rounds);
  const known = bagOf(clubs)
    .filter((c) => !isPutter(c))
    .flatMap((c) => clubDistance(c, lengths) ?? [])
    .sort((a, b) => b.yards - a.yards)
    .slice(0, TEE_CLUBS);
  return {
    course: course.name,
    courseId: course.id,
    note:
      'Every distance is measured on the map from the tee he picked, or the one where the map starts the hole. Tee markers move from day to day. Wind and hills are not included. Only hazards drawn on the map are listed, so there may be others.',
    holes: holes.map((info, i) => {
      const map = onMap[i];
      const parIsGuess = !course.holes[i]!.parKnown && !notes?.holes.some((n) => n.number === info.number);
      return {
        hole: info.number,
        par: info.par,
        ...(parIsGuess && { parIsGuess }),
        strokeIndex: info.strokeIndex ?? null,
        ...(map ? map.facts : { notOnMap: true }),
        ...(map && info.par >= 4 && { teeShots: teeShots(map, known) }),
        hisScoresHere: history(rounds, course.id, info.number),
      };
    }),
    clubs: clubStats(clubs, rounds),
  };
}

export type CourseForClaude = ReturnType<typeof describeCourse>;

/** Null when the course isn't on this phone. */
export function courseForClaude(courseId: string, rounds: Round[], clubs: Club[]): CourseForClaude | null {
  const course = getCourse(courseId);
  if (!course) return null;
  const saved = store.get<string, SavedCourse>('courses', propertyId(courseId))!;
  return describeCourse(
    {
      course,
      neighbours: coursesIn(saved).flatMap((c) => c.holes),
      notes: store.get('courseNotes', courseId),
      plans: course.holes.map((h) => store.get('holePlans', planId(course, h))),
    },
    rounds,
    clubs,
  );
}

const CHOSEN = 'claude-plan-course';

/** The course he last asked for a game plan for. Losing it only means tapping Game plan again. */
export const chosenCourse = (): string | null => localStorage.getItem(CHOSEN);
export const chooseCourse = (courseId: string) => localStorage.setItem(CHOSEN, courseId);
