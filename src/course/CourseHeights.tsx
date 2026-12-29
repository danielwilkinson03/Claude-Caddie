import { useHeightDownloads } from '../conditions/elevation';
import { useSavedCourses } from './saved';
import { useSlopeDownloads } from './slopes';

/** Fetches ground heights and green slopes for saved courses while he is in any menu, since a download can finish after he has moved on. */
export function CourseHeights() {
  const courses = useSavedCourses();
  useHeightDownloads(courses);
  useSlopeDownloads(courses);
  return null;
}
