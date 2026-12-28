/** Placeholder until the course maps land. The maps work replaces this folder; its exports keep these props. */
import type { CourseSummary, GpsFix, Shot } from '../types';

export interface HoleMapProps {
  courseId: string | null;
  hole: number;
  position: GpsFix | null;
  shots: Shot[];
  /** Yards to the middle of the green, or null when it can't be measured. Drives the club suggestion. */
  onTargetYards?: (yards: number | null) => void;
}

export function HoleMap(_props: HoleMapProps) {
  return <div className="notice">No map for this course, so no distances to the green.</div>;
}

export function CoursePicker(_props: { onPick: (course: CourseSummary) => void }) {
  return null;
}
