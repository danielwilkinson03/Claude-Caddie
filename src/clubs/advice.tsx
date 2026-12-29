import { useCallback, useMemo } from 'react';
import { isTooWindy } from '../conditions';
import { heightAt } from '../conditions/elevation';
import type { SavedHeights } from '../conditions/elevation';
import { estimate, recentWeather } from '../conditions/playsLike';
import type { PlaysLike } from '../conditions/playsLike';
import { projectionAt, YARDS_PER_METRE } from '../course/geo';
import { markOf, useNotes } from '../course/notes';
import type { Course, CourseHole } from '../course/osm';
import { greenMiddle, planId } from '../course/plan';
import { propertyId, useCourse } from '../course/saved';
import { useGps } from '../gps/gps';
import { useDoc, useList } from '../storage/store';
import type { LatLon, Round } from '../types';
import { lengthsByClub, suggestClub } from './clubs';
import { missPatterns } from './misses';
import { adviseClub, describeAdvice, terrainOf } from './trouble';
import type { ClubAdvice, Situation } from './trouble';
import './clubs.css';

const NO_SPOTS: LatLon[] = [];

type Adviser = (from: LatLon, about: Partial<Pick<Situation, 'spots' | 'target' | 'carryTo'>>) => ClubAdvice | null;

/** Suggests a club from anywhere on a hole, using his clubs, his misses and the hazards on the map. */
export function useAdviser(course: Course | null, hole: CourseHole | undefined, green: LatLon | null): Adviser {
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const lengths = useMemo(() => lengthsByClub(rounds), [rounds]);
  const patterns = useMemo(() => missPatterns(clubs, rounds), [clubs, rounds]);
  const terrain = useMemo(() => (course && hole ? terrainOf(course, hole) : null), [course, hole]);
  return useCallback(
    (from, about) =>
      course && hole && terrain ? adviseClub({ from, course, hole, terrain, green, spots: NO_SPOTS, ...about }, clubs, lengths, patterns) : null,
    [course, hole, terrain, green, clubs, lengths, patterns],
  );
}

/** What a shot from one place to another plays like today, by the same rules as for the green. */
function todayFor(from: LatLon, at: LatLon, yards: number, weather: Round['weather'], heights: SavedHeights | undefined): PlaysLike | null {
  const way = projectionAt(from).toXY(at);
  const [here, there] = heights ? [heightAt(heights, from), heightAt(heights, at)] : [null, null];
  const rise = here === null || there === null ? null : (there - here) * YARDS_PER_METRE;
  return estimate(Math.round(yards), ((Math.atan2(way.x, way.y) * 180) / Math.PI + 360) % 360, recentWeather(weather, Date.now()), rise);
}

interface HoleAdvice extends ClubAdvice {
  /** What the distance to his planned spot plays like, when wind or hills change it, and what that leaves out. */
  spotPlaysLike?: string | undefined;
}

/** The suggestion on the hole screen. Null when the green can't be measured well, or the wind is too strong. */
export function useClubAdvice(round: Round, number: number, toGreen: number | null, playsLike: PlaysLike | null): HoleAdvice | null {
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
  const heights = useDoc<string, SavedHeights>('elevation', round.courseId && propertyId(round.courseId));
  const { weather } = round;
  const advise = useAdviser(course, hole, green);
  const windy = isTooWindy(round);
  const yards = playsLike?.yards ?? toGreen;
  return useMemo(() => {
    if (toGreen === null || yards === null || windy) return null;
    const today = (at: LatLon, away: number) => fix && todayFor(fix, at, away, weather, heights);
    const carryTo = (at: LatLon, away: number) => away / (today(at, away)?.yards ?? away);
    const advice = fix && toGreen > 0 ? advise(fix, { spots, carryTo }) : null;
    if (advice?.aim?.kind === 'spot') {
      const like = today(advice.aim.at, advice.aim.yards);
      if (!like || like.yards === like.measured) return advice;
      const unknown = [!like.windCounted && 'wind', like.riseYards === null && 'hills'].filter(Boolean).join(' and ');
      return { ...advice, spotPlaysLike: `${like.yards}${unknown && `, ${unknown} unknown`}` };
    }
    if (advice) return advice;
    // Without a map of the hole there is only the distance to go on.
    const plain = suggestClub(yards, clubs, lengthsByClub(rounds));
    return plain && { ...plain, aim: null, risk: null, insteadOf: null, tooFewShots: null, inRange: null };
  }, [toGreen, yards, windy, fix, advise, spots, weather, heights, clubs, rounds]);
}

/** One line under the suggested club, only when there is something to watch for. */
export function AdviceNote({ advice }: { advice: HoleAdvice }) {
  // Without this, a club that goes further than the spot looks like a mistake.
  const like = advice.spotPlaysLike ? `, plays like ${advice.spotPlaysLike}` : '';
  const toSpot = advice.aim?.kind === 'spot' && `To your spot, ${Math.round(advice.aim.yards)} yd${like}.`;
  const says = [toSpot, describeAdvice(advice)].filter(Boolean).join(' ');
  return says ? <span className="advice-note">{says}</span> : null;
}
