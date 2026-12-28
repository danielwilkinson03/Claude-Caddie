import { useHeightDownloads } from '../conditions/elevation';
import { useSavedCourses } from './saved';

/** Fetches ground heights for saved courses while he is in any menu, since a download can finish after he has moved on. */
export function CourseHeights() {
  useHeightDownloads(useSavedCourses());
  return null;
}
