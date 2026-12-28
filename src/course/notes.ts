// What Daniel adds about a course himself: pars, marked greens and the tee rating. Works with or without a map.

import { newId, store, useDoc } from '../storage/store';
import type { CourseNotes, CourseSummary, GpsFix, HoleInfo, TeeRating } from '../types';
import { gaps } from './osm';
import type { Course } from './osm';

/** Courses he plays without a map have ids like "own/…". Their holes live only in the notes. */
const OWN = 'own/';
export const isOwn = (courseId: string) => courseId.startsWith(OWN);

export type Part = 'all' | 'front' | 'back';

/** The holes to play, in playing order, beginning at `start` and carrying on round to the hole before it. */
export function playingOrder(holes: HoleInfo[], part: Part, start?: number): HoleInfo[] {
  const chosen = part === 'all' ? holes : holes.filter((h) => (part === 'front' ? h.number <= 9 : h.number > 9));
  const from = Math.max(0, chosen.findIndex((h) => h.number === start));
  return [...chosen.slice(from), ...chosen.slice(0, from)];
}

/** Uses his pars in place of the map's. */
export function withNotes(course: CourseSummary, notes: CourseNotes | undefined): CourseSummary {
  if (!notes) return course;
  return { ...course, holes: course.holes.map((h) => ({ ...h, ...notes.holes.find((n) => n.number === h.number) })) };
}

/** The map's warnings, without the ones he has already put right. */
export function warningsFor(course: Course, notes: CourseNotes | undefined): string[] {
  const holes = course.holes.map((h) => (notes?.holes.some((n) => n.number === h.number) ? { ...h, parKnown: true } : h));
  return [...course.notices, ...gaps(holes, course.features, (hole) => !!notes?.greens[hole])];
}

export function withPar(notes: CourseNotes, hole: number, par: number): CourseNotes {
  const others = notes.holes.filter((h) => h.number !== hole);
  const holes = [...others, { ...notes.holes.find((h) => h.number === hole), number: hole, par }];
  return { ...notes, holes: holes.sort((a, b) => a.number - b.number) };
}

export function withGreen(notes: CourseNotes, hole: number, spot: GpsFix | null): CourseNotes {
  const greens = { ...notes.greens };
  if (spot) greens[hole] = spot;
  else delete greens[hole];
  return { ...notes, greens };
}

/** A rating only counts when the whole course it describes was played. */
export function teeFor(notes: CourseNotes | undefined, courseHoles: number, played: number): TeeRating | null {
  const tee = notes?.tee;
  return tee && played === courseHoles && !!tee.nineHoles === (courseHoles === 9) ? tee : null;
}

/** Reads what he typed. Both left empty means no rating. */
export function readTee(ratingText: string, slopeText: string, courseHoles: number): { tee: TeeRating | null } | { problem: string } {
  const [r, s] = [ratingText.trim().replace(',', '.'), slopeText.trim()];
  if (!r && !s) return { tee: null };
  const rating = Number(r);
  const slope = Number(s);
  const nine = courseHoles === 9;
  const [low, high] = nine ? [25, 45] : [50, 85];
  if (nine && rating >= 50 && rating <= 85)
    return { problem: 'That looks like a rating for 18 holes. Enter the one for nine holes.' };
  if (!nine && rating >= 25 && rating <= 45)
    return { problem: 'That looks like a rating for nine holes. Enter the one for 18 holes.' };
  if (!(rating >= low && rating <= high)) return { problem: `Course rating should be between ${low} and ${high}, such as ${nine ? '35.7' : '71.4'}.` };
  if (!(Number.isInteger(slope) && slope >= 55 && slope <= 155)) return { problem: 'Slope should be a whole number from 55 to 155.' };
  return { tee: { rating, slope, ...(nine && { nineHoles: true }) } };
}

const plainHoles = (from: number, to: number): HoleInfo[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ number: from + i, par: 4 }));

/** The remembered course with this name, or a new one. A nine he now plays as 18 gains the missing holes. */
export function ownCourse(all: CourseNotes[], typed: string, count: 9 | 18): CourseNotes {
  const name = typed.trim();
  const known = all.find((n) => isOwn(n.id) && n.name.toLowerCase() === name.toLowerCase());
  if (!known) return { id: OWN + newId(), name, holes: plainHoles(1, count), greens: {}, tee: null };
  return known.holes.length >= count ? known : { ...known, holes: [...known.holes, ...plainHoles(known.holes.length + 1, count)] };
}

export const getNotes = (courseId: string) => store.get('courseNotes', courseId);
export const useNotes = (courseId: string | null) => useDoc('courseNotes', courseId);

/** Always changes the latest saved notes. Does nothing for a course without a map that he has since removed. */
export function changeNotes(courseId: string, name: string, change: (notes: CourseNotes) => CourseNotes): void {
  const now = getNotes(courseId) ?? (isOwn(courseId) ? null : { id: courseId, name, holes: [], greens: {}, tee: null });
  if (now) void store.put('courseNotes', courseId, change(now));
}

/** Keeps a par he corrected during a round for the next time he plays there. */
export function rememberPar(courseId: string | null, courseName: string, hole: number, par: number): void {
  if (courseId) changeNotes(courseId, courseName, (n) => withPar(n, hole, par));
}

/** Middle of a green he marked himself. */
export const markOf = (notes: CourseNotes | undefined, hole: number): GpsFix | null => notes?.greens[hole] ?? null;
