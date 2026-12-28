// Courses kept on the phone. Reading them never needs a connection.

import { store, useDoc, useList } from '../storage/store';
import type { CourseNotes, CourseSummary } from '../types';
import type { SavedCourse } from './download';
import { isOwn, warningsFor, withNotes } from './notes';
import { parseCourses } from './osm';
import type { Course } from './osm';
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

export const useSavedCourses = () => useList<string, SavedCourse>(COLLECTION);

export const saveCourse = (course: SavedCourse) => store.put(COLLECTION, course.id, course);

export function summarise(course: Course): CourseSummary {
  return {
    id: course.id,
    name: course.name,
    holes: course.holes.map(({ number, par, strokeIndex }) => ({ number, par, ...(strokeIndex && { strokeIndex }) })),
  };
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
