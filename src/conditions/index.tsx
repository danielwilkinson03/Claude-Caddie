import { useMemo } from 'react';
import { centroid, projectionAt, YARDS_PER_METRE } from '../course/geo';
import type { SavedCourse } from '../course/download';
import { getNotes, markOf } from '../course/notes';
import { mainRing } from '../course/osm';
import type { Course } from '../course/osm';
import { getCourse, propertyId, useCourse } from '../course/saved';
import { isAccurate, useGps } from '../gps/gps';
import { useDoc } from '../storage/store';
import type { GpsFix, LatLon, Round } from '../types';
import './conditions.css';
import { heightAt, heightsFor, useHeightDownloads } from './elevation';
import type { SavedHeights } from './elevation';
import { ageMinutes, compass, describeWind, estimate, recentWeather, tooWindy, windAngle } from './playsLike';
import type { PlaysLike } from './playsLike';
import { useWeatherUpdates } from './weather';

export type { PlaysLike } from './playsLike';

/** The wind is known and too strong for the plays-like rules, so a club picked from the measured distance would mislead. */
export const isTooWindy = (round: Round) => tooWindy(recentWeather(round.weather, Date.now()));

const FEET_PER_YARD = 3;
/** Smaller height differences than this are within the error of the height map. */
const LEVEL_FT = 3;
/** Beside the green, a few steps would swing the direction round, so the hole's own direction is used. */
const BESIDE_GREEN_M = 40;
/** Further than the hole's length plus this from the green, he isn't playing the hole. */
const OFF_HOLE_M = 150;

const bearing = (x: number, y: number) => ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;

/** Which way the hole plays from here, matching the way the map is turned. Null when the hole isn't on the map. */
function direction(course: Course | null, number: number, me: LatLon | null): { bearing: number; green: LatLon | null } | null {
  const hole = course?.holes.find((h) => h.number === number);
  if (!hole?.line) return null;
  const tee = hole.line[0]!;
  const flat = projectionAt(tee);
  const ring = hole.green && mainRing(hole.green, flat.toXY);
  const mark = ring ? null : markOf(getNotes(course!.id), number);
  const middle = ring ? centroid(ring) : mark && flat.toXY(mark);
  const end = middle ?? flat.toXY(hole.line.at(-1)!);
  const mine = me && flat.toXY(me);
  const left = mine ? Math.hypot(end.x - mine.x, end.y - mine.y) : 0;
  const from = mine && left > BESIDE_GREEN_M && left < Math.hypot(end.x, end.y) + OFF_HOLE_M ? mine : { x: 0, y: 0 };
  return { bearing: bearing(end.x - from.x, end.y - from.y), green: middle && flat.toLatLon(middle) };
}

/** `measured` must come from the same position. Null when it isn't known or the position is poor. */
function playsLikeFrom(
  round: Round, course: Course | null, heights: SavedHeights | undefined, hole: number, fix: GpsFix | null, measured: number | null, now: number,
): PlaysLike | null {
  if (measured === null || !isAccurate(fix)) return null;
  const way = direction(course, hole, fix);
  if (!way?.green) return null;
  const here = heights ? heightAt(heights, fix) : null;
  const there = heights ? heightAt(heights, way.green) : null;
  const rise = here === null || there === null ? null : (there - here) * YARDS_PER_METRE;
  return estimate(measured, way.bearing, recentWeather(round.weather, now), rise);
}

const NONE: SavedCourse[] = [];

/** What `measuredYards` to the middle of the green plays like, or null when the conditions aren't known. */
export function usePlaysLike(round: Round, hole: number, measuredYards: number | null): PlaysLike | null {
  const { fix } = useGps();
  const property = round.courseId && propertyId(round.courseId);
  const course = useCourse(round.courseId);
  const saved = useDoc<string, SavedCourse>('courses', property);
  const heights = useDoc<string, SavedHeights>('elevation', property);
  useHeightDownloads(useMemo(() => (saved ? [saved] : NONE), [saved]));
  // Asked for at the course itself, because he may open the round before he gets there.
  useWeatherUpdates(round, course?.holes.find((h) => h.line)?.line?.[0] ?? fix);
  return playsLikeFrom(round, course, heights, hole, fix, measuredYards, Date.now());
}

function describeRise(riseYards: number | null): string {
  if (riseYards === null) return 'hills unknown';
  const feet = Math.round(riseYards * FEET_PER_YARD);
  if (Math.abs(feet) < LEVEL_FT) return 'level';
  return feet > 0 ? `up ${feet} ft` : `down ${-feet} ft`;
}

/** One line under the map with the wind and the plays-like distance. Shows nothing when there is nothing to say. */
export function ConditionsLine({ round, hole, playsLike }: { round: Round; hole: number; playsLike: PlaysLike | null }) {
  const { fix } = useGps();
  const course = useCourse(round.courseId);
  const now = Date.now();
  const weather = recentWeather(round.weather, now);
  if (!weather && !playsLike) return null;
  const way = direction(course, hole, fix);
  const angle = weather && way ? windAngle(weather.windFromDeg, way.bearing) : null;
  const mph = weather && Math.round(weather.windMph);
  const age = weather && ageMinutes(weather, now);
  const wind = !weather
    ? 'wind unknown'
    : mph === 0
      ? 'No wind'
      : angle === null
        ? `Wind ${mph} mph from ${compass(weather.windFromDeg)}`
        : `${mph} mph${tooWindy(weather) ? ', too strong for a club suggestion' : ''}`;
  return (
    <div className="conditions" role="group" aria-label="Conditions">
      {playsLike && (
        <span className="cl-plays">
          {playsLike.measured} plays like <b>{playsLike.yards}</b>
        </span>
      )}
      <span className="cl-why">
        <span className="cl-row">
          {weather && angle !== null && mph !== 0 && (
            <svg viewBox="0 0 24 24" role="img" aria-label={`Wind ${describeWind(angle)}`} style={{ rotate: `${Math.round(angle + 180)}deg` }}>
              <path d="M12 2 20 12H15V22H9V12H4Z" />
            </svg>
          )}
          {[wind, playsLike && describeRise(playsLike.riseYards)].filter(Boolean).join(' · ')}
        </span>
        {weather && (
          <small>
            {age ? `${age} min ago` : 'Just now'} ·{' '}
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
              Open-Meteo
            </a>
          </small>
        )}
      </span>
    </div>
  );
}

/** What Claude is told about the wind and hills for this shot. Null when nothing is known. */
export function conditionsForClaude(round: Round, hole: number, fix: GpsFix | null, measuredYards: number | null, now = Date.now()) {
  const course = round.courseId ? getCourse(round.courseId) : null;
  const heights = round.courseId ? heightsFor(propertyId(round.courseId)) : undefined;
  const weather = recentWeather(round.weather, now);
  const playsLike = playsLikeFrom(round, course, heights, hole, fix, measuredYards, now);
  if (!weather && !playsLike) return null;
  const way = direction(course, hole, fix);
  const rise = playsLike?.riseYards ?? null;
  const missing = playsLike && [!playsLike.windCounted && 'wind and temperature', rise === null && 'hills'].filter(Boolean).join(' or ');
  return {
    ...(weather && {
      weather: {
        minutesOld: ageMinutes(weather, now),
        temperatureF: Math.round(weather.tempF),
        windMph: Math.round(weather.windMph),
        gustsMph: weather.gustMph === null ? null : Math.round(weather.gustMph),
        windFrom: compass(weather.windFromDeg),
        ...(way && { windOnThisShot: describeWind(windAngle(weather.windFromDeg, way.bearing)) }),
      },
    }),
    ...(rise !== null && { [rise >= 0 ? 'greenIsHigherByYards' : 'greenIsLowerByYards']: Math.abs(Math.round(rise)) }),
    ...(playsLike && {
      playsLikeYards: playsLike.yards,
      note:
        'playsLikeYards is the app\'s estimate for the middle of the green, not a measured distance. Always call it "plays like".' +
        (missing ? ` It leaves out ${missing}, which the app doesn't know right now.` : ''),
    }),
  };
}
