// Courses kept on the phone. Reading them never needs a connection.

import { useMemo } from 'react';
import { store, useDoc, useList } from '../storage/store';
import type { CourseNotes, CourseSummary, GpsFix } from '../types';
import type { SavedCourse } from './download';
import { changeNotes, isOwn, warningsFor, withGreen, withNotes, withPar } from './notes';
import { parseCourses } from './osm';
import type { Course, CourseHole } from './osm';
import { unpack } from './pack';

const COLLECTION = 'courses';

const parsed = new WeakMap<SavedCourse, Course[]>();

/** Reads a saved course once, then reuses the result until it is downloaded again. */
export function coursesIn(saved: SavedCourse): Course[] {
  let courses = parsed.get(saved);
  if (!courses) parsed.set(saved, (courses = parseCourses(saved.id, saved.name, saved.elements.map(unpack))));
  return courses;
}

/** "way/123#Blue" is one loop of the property saved as "way/123". */
export const propertyId = (courseId: string) => courseId.split('#')[0]!;

const pick = (saved: SavedCourse | undefined, courseId: string | null) =>
  (saved && coursesIn(saved).find((c) => c.id === courseId)) ?? null;

export function getCourse(courseId: string): Course | null {
  return pick(store.get<string, SavedCourse>(COLLECTION, propertyId(courseId)), courseId);
}

export function useCourse(courseId: string | null): Course | null {
  return pick(useDoc<string, SavedCourse>(COLLECTION, courseId && propertyId(courseId)), courseId);
}

const NO_HOLES: CourseHole[] = [];

/** Every hole on the same property, including those of its other courses. */
export function usePropertyHoles(courseId: string): CourseHole[] {
  const saved = useDoc<string, SavedCourse>(COLLECTION, propertyId(courseId));
  return useMemo(() => (saved ? coursesIn(saved).flatMap((c) => c.holes) : NO_HOLES), [saved]);
}

export const useSavedCourses = () => useList<string, SavedCourse>(COLLECTION);

export const saveCourse = (course: SavedCourse) => store.put(COLLECTION, course.id, course);

export function summarise(course: Course): CourseSummary {
  return {
    id: course.id,
    name: course.name,
    holes: course.holes.map(({ number, par, strokeIndex }) => ({ number, par, ...(strokeIndex && { strokeIndex }) })),
  };
}

/**
 * Everywhere the same hole on the ground appears. One property can be listed as several courses, such as
 * "Red + White" and "White + Red", and what he learns about a hole should follow it.
 */
export function sameHole(courseId: string, name: string, hole: number): { id: string; name: string; hole: number }[] {
  const here = [{ id: courseId, name, hole }];
  const saved = store.get<string, SavedCourse>(COLLECTION, propertyId(courseId));
  const courses = saved ? coursesIn(saved) : [];
  const wayId = courses.find((c) => c.id === courseId)?.holes.find((h) => h.number === hole)?.wayId;
  if (wayId === undefined) return here;
  // A hole that isn't on the map can only be matched by number, which is safe between the nine and "all 18 holes".
  const numbered = [saved!.id, `${saved!.id}#18`];
  const others = courses
    .filter((c) => c.id !== courseId)
    .flatMap((c) =>
      c.holes
        .filter((h) =>
          wayId === null
            ? h.wayId === null && h.number === hole && numbered.includes(courseId) && numbered.includes(c.id)
            : h.wayId === wayId,
        )
        .map((h) => ({ id: c.id, name: c.name, hole: h.number })),
    );
  return [...here, ...others];
}

/** Keeps a par he corrected for the next time he plays there. */
export function rememberPar(courseId: string | null, courseName: string, hole: number, par: number): void {
  if (!courseId) return;
  for (const at of sameHole(courseId, courseName, hole)) changeNotes(at.id, at.name, (n) => withPar(n, at.hole, par));
}

/** Saves the middle of a green, or forgets it when `spot` is null. */
export function markGreen(courseId: string, courseName: string, hole: number, spot: GpsFix | null): void {
  for (const at of sameHole(courseId, courseName, hole)) changeNotes(at.id, at.name, (n) => withGreen(n, at.hole, spot));
}

/** A course he can start a round on, with his own corrections applied. */
export interface Playable {
  course: CourseSummary;
  mapped: boolean;
  /** Some pars are guesses he hasn't confirmed. */
  parsGuessed: boolean;
  notes: CourseNotes | undefined;
  warnings: string[];
}

/** Downloaded courses, newest first, then the ones he plays without a map. */
export function usePlayable(): Playable[] {
  const saved = useSavedCourses();
  const allNotes = useList('courseNotes');
  const mapped = [...saved]
    .sort((a, b) => b.downloadedAt - a.downloadedAt)
    .flatMap(coursesIn)
    .map((c) => {
      const notes = allNotes.find((n) => n.id === c.id);
      return {
        course: withNotes(summarise(c), notes),
        mapped: true,
        parsGuessed: c.holes.some((h) => !h.parKnown && !notes?.holes.some((n) => n.number === h.number)),
        notes,
        warnings: warningsFor(c, notes),
      };
    });
  const own = allNotes
    .filter((n) => isOwn(n.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((n) => ({ course: { id: n.id, name: n.name, holes: n.holes }, mapped: false, parsGuessed: false, notes: n, warnings: [] }));
  return [...mapped, ...own];
}
