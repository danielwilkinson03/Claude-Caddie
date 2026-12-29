import { useCallback, useMemo } from 'react';
import { isTooWindy } from '../conditions';
import type { PlaysLike } from '../conditions';
import { markOf, useNotes } from '../course/notes';
import type { Course, CourseHole } from '../course/osm';
import { greenMiddle, planId } from '../course/plan';
import { useCourse } from '../course/saved';
import { useGps } from '../gps/gps';
import { useDoc, useList } from '../storage/store';
import type { LatLon, Round } from '../types';
import { lengthsByClub, suggestClub } from './clubs';
import { missPatterns } from './misses';
import { adviseClub, describeAdvice, terrainOf } from './trouble';
import type { ClubAdvice } from './trouble';
import './clubs.css';

type Adviser = (from: LatLon, spots: LatLon[], carry?: number) => ClubAdvice | null;

/** Suggests a club from anywhere on a hole, using his clubs, his misses and the hazards on the map. */
export function useAdviser(course: Course | null, hole: CourseHole | undefined, green: LatLon | null): Adviser {
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const lengths = useMemo(() => lengthsByClub(rounds), [rounds]);
  const patterns = useMemo(() => missPatterns(clubs, rounds), [clubs, rounds]);
  const terrain = useMemo(() => (course && hole ? terrainOf(course, hole) : null), [course, hole]);
  return useCallback(
    (from, spots, carry) =>
      course && hole && terrain ? adviseClub({ from, course, hole, terrain, green, spots, carry }, clubs, lengths, patterns) : null,
    [course, hole, terrain, green, clubs, lengths, patterns],
  );
}

const NO_SPOTS: LatLon[] = [];

/** The suggestion on the hole screen. Null when the green can't be measured well, or the wind is too strong. */
export function useClubAdvice(round: Round, number: number, toGreen: number | null, playsLike: PlaysLike | null): ClubAdvice | null {
  const { fix } = useGps();
  const course = useCourse(round.courseId);
  const notes = useNotes(round.courseId);
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const hole = course?.holes.find((h) => h.number === number);
  const mark = markOf(notes, number);
  const green = useMemo(() => (hole ? greenMiddle(hole, mark) : null), [hole, mark]);
  const plan = useDoc('holePlans', course && hole?.line ? planId(course, hole) : null);
  const spots = plan?.spots ?? NO_SPOTS;
  const advise = useAdviser(course, hole, green);
  const windy = isTooWindy(round);
  const yards = playsLike?.yards ?? toGreen;
  return useMemo(() => {
    if (toGreen === null || yards === null || windy) return null;
    const advice = fix && toGreen > 0 ? advise(fix, spots, toGreen / yards) : null;
    if (advice) return advice;
    // Without a map of the hole there is only the distance to go on.
    const plain = suggestClub(yards, clubs, lengthsByClub(rounds));
    return plain && { ...plain, aim: null, risk: null, insteadOf: null, tooFewShots: null, inRange: null };
  }, [toGreen, yards, windy, fix, advise, spots, clubs, rounds]);
}

/** One line under the suggested club, only when there is something to watch for. */
export function AdviceNote({ advice }: { advice: ClubAdvice }) {
  const toSpot = advice.aim?.kind === 'spot' && `To your spot, ${Math.round(advice.aim.yards)} yd.`;
  const says = [toSpot, describeAdvice(advice)].filter(Boolean).join(' ');
  return says ? <span className="advice-note">{says}</span> : null;
}
