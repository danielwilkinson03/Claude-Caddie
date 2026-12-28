/** Shapes shared by every part of the app. Saved ones change only with a migration (src/storage/migrations.ts). */

export interface LatLon {
  lat: number;
  lon: number;
}

export interface GpsFix extends LatLon {
  /** Radius in metres the phone believes it is within. */
  accuracyM: number;
  /** Epoch milliseconds. */
  at: number;
}

export interface HoleInfo {
  number: number;
  par: number;
  strokeIndex?: number;
}

export interface CourseSummary {
  id: string;
  name: string;
  holes: HoleInfo[];
}

export interface Club {
  id: string;
  name: string;
  /** What Daniel says he hits it, in yards. Null until he enters it. */
  carryYards: number | null;
  /** Position in the bag, longest club first. */
  order: number;
  /** Out of the bag, but kept because old shots refer to it. */
  retired?: boolean;
}

export interface Shot {
  id: string;
  hole: number;
  /** Club id. */
  club: string | null;
  start: GpsFix | null;
  end: GpsFix | null;
  /** True when he tapped "Ball is here", rather than the end coming from where the next shot began. */
  endMarked?: boolean;
  at: number;
}

export interface HoleScore {
  strokes: number | null;
  putts: number | null;
  penalties: number;
}

export interface Round {
  id: string;
  courseId: string | null;
  courseName: string;
  startedAt: number;
  finishedAt: number | null;
  /** Copied from the course at the start, so later course changes never alter a round. */
  holes: HoleInfo[];
  currentHole: number;
  scores: Record<number, HoleScore>;
  shots: Shot[];
}
