// Courses kept on the phone. Reading them never needs a connection.

import { store, useDoc, useList } from '../storage/store';
import type { CourseSummary } from '../types';
import type { SavedCourse } from './download';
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
