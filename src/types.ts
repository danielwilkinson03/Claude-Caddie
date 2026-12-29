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
  /** He showed this spot on the map himself, so nothing measured to or from it counts as a distance. */
  tapped?: boolean;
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
  /** A duff or a punch-out, so it doesn't count towards the club's distance. */
  mishit?: boolean;
}

export type Fairway = 'hit' | 'left' | 'right';

/** How long the first putt looked, in feet. Judged by eye, because GPS is too rough on a green. */
export type FirstPutt = 'under5' | '5to10' | '10to20' | '20to40' | 'over40';

export interface HoleScore {
  strokes: number | null;
  putts: number | null;
  penalties: number;
  /** Where the tee shot finished on a par 4 or 5. Missing when he didn't say. */
  fairway?: Fairway | null;
  firstPutt?: FirstPutt | null;
}

/** The numbers printed on a scorecard for the tees he plays. Needed for a handicap. */
export interface TeeRating {
  /** Course rating, such as 71.4. */
  rating: number;
  /** Slope rating, 55 to 155. */
  slope: number;
  /** True when the numbers are for nine holes. */
  nineHoles?: boolean;
}

/** What Daniel has added about a course himself. Kept apart from the downloaded map, which gets replaced. */
export interface CourseNotes {
  /** The course id a round uses, including courses he plays without a map. */
  id: string;
  name: string;
  /** Pars and handicaps as he last corrected them. */
  holes: HoleInfo[];
  /** Middle of the green by hole number, recorded by GPS while he stood on it. */
  greens: Record<number, GpsFix>;
  tee: TeeRating | null;
}

/** One hole he placed himself on the aerial photo. */
export interface PlacedHole {
  /** Null when the map already has the hole and only its green was missing. */
  tee: LatLon | null;
  /** Corners between the tee and the green, in order. */
  bends: LatLon[];
  /** The edge of the green, in order, without repeating the first point. */
  green: LatLon[];
  /** Placed for him, and he hasn't said it's right yet. */
  unchecked?: boolean;
}

export interface PlacedHazard {
  id: number;
  kind: 'bunker' | 'water';
  edge: LatLon[];
}

/** What he placed on the aerial photo because the downloaded map doesn't have it. A new download never replaces it. */
export interface CourseDrawing {
  /** The property's id, such as "way/123". */
  id: string;
  format: 1;
  /** How many holes the property has. Null when the map has its holes and only some are missing. */
  count: 9 | 18 | 27 | 36 | null;
  /** By hole number, or "loop/number" for one loop of a property with several (`placeKey` in drawing.ts). */
  holes: Record<string, PlacedHole>;
  hazards: PlacedHazard[];
}

/** How Daniel means to play a hole, made in the course preview. */
export interface HolePlan {
  /** The map's own id for the hole, which is the same in every version of the course. */
  id: string;
  /** The tee he picked. Null for the one where the map starts the hole. */
  tee: LatLon | null;
  /** Where he wants each shot to finish, in order. */
  spots: LatLon[];
  /** When he last changed the spots. A plan says where he was aiming only in rounds started after this. */
  savedAt?: number;
}

/** Live weather when it was last fetched. */
export interface Weather {
  at: number;
  tempF: number;
  windMph: number;
  gustMph: number | null;
  /** Compass direction the wind blows from, in degrees. */
  windFromDeg: number;
}

/** His own words about a round, asked once it is finished. An empty answer was skipped. */
export interface Debrief {
  feltGood: string;
  costMe: string;
  /** How he was playing, such as tired or a sore back. */
  howIWas: string;
}

export interface Player {
  id: string;
  name: string;
  /** Strokes he or she gets over the round in the side games. */
  strokesGiven: number;
}

export type GameKind = 'skins' | 'match' | 'nassau';

/** The others in the group. Daniel's own scores stay in `Round.scores`. */
export interface Group {
  players: Player[];
  /** Strokes by player id, then by hole number. */
  scores: Record<string, Record<number, number>>;
  /** Strokes Daniel gets over the round in the side games. */
  myStrokesGiven: number;
  games: GameKind[];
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
  /** Copied from the course notes at the start. */
  tee?: TeeRating | null;
  weather?: Weather | null;
  debrief?: Debrief | null;
  /** Where he put the flag, by hole number. Placed by eye, so never call it the measured flag. */
  flags?: Record<number, LatLon>;
  group?: Group | null;
}

export type GamePart = 'driving' | 'approach' | 'shortGame' | 'putting';

/** What he is aiming for. There is only one, saved under the id 'current'. */
export interface Goal {
  id: string;
  kind: 'handicap' | 'score';
  target: number;
  /** The one part of his game he is working on. */
  focus: GamePart | null;
  setAt: number;
}

/** Something Claude suggested and Daniel chose to keep. Nothing is saved here before he approves it. */
export interface Advice {
  id: string;
  kind: 'hole' | 'focus' | 'practice';
  text: string;
  /** The course a hole plan is for. */
  courseId: string | null;
  hole: number | null;
  savedAt: number;
}

/** Which way each green tilts overall, from public height data. An estimate, and never how a putt breaks. */
export interface GreenSlopes {
  /** The course id. */
  id: string;
  format: 1;
  fetchedAt: number;
  /** By hole number. Null when the data can't show a tilt for that green. */
  greens: Record<number, { downhillDeg: number; percent: number } | null>;
}

/** Switches in Settings. Saved under the id 'app'. */
export interface Settings {
  volumeButtonMarksShot: boolean;
  nextHoleByItself: boolean;
}
