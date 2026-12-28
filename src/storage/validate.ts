type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const orNull = (test: (v: unknown) => boolean) => (v: unknown) => v === null || test(v);
const isText = (v: unknown) => typeof v === 'string';

const isFix = orNull((v) => isObject(v) && [v.lat, v.lon, v.accuracyM, v.at].every(isNumber));
const isHole = (v: unknown) => isObject(v) && isNumber(v.number) && isNumber(v.par);
const optional = (test: (v: unknown) => boolean) => (v: unknown) => v === undefined || v === null || test(v);
const isTee = (v: unknown) => isObject(v) && isNumber(v.rating) && isNumber(v.slope);
const isWeather = (v: unknown) =>
  isObject(v) && [v.at, v.tempF, v.windMph, v.windFromDeg].every(isNumber) && orNull(isNumber)(v.gustMph);
const isFairway = (v: unknown) => v === 'hit' || v === 'left' || v === 'right';
const isScore = (v: unknown) =>
  isObject(v) && orNull(isNumber)(v.strokes) && orNull(isNumber)(v.putts) && isNumber(v.penalties) &&
  optional(isFairway)(v.fairway);
const isShot = (v: unknown) =>
  isObject(v) && isText(v.id) && isNumber(v.hole) && orNull(isText)(v.club) && isFix(v.start) && isFix(v.end) && isNumber(v.at);

const isClub = (v: Fields) => isText(v.name) && orNull(isNumber)(v.carryYards) && isNumber(v.order);
const isRound = (v: Fields) =>
  orNull(isText)(v.courseId) &&
  isText(v.courseName) &&
  isNumber(v.startedAt) &&
  orNull(isNumber)(v.finishedAt) &&
  Array.isArray(v.holes) &&
  v.holes.every(isHole) &&
  v.holes.some((h: Fields) => h.number === v.currentHole) &&
  isObject(v.scores) &&
  Object.values(v.scores).every(isScore) &&
  Array.isArray(v.shots) &&
  v.shots.every(isShot) &&
  optional(isTee)(v.tee) &&
  optional(isWeather)(v.weather);
const isNotes = (v: Fields) =>
  isText(v.name) &&
  Array.isArray(v.holes) &&
  v.holes.every(isHole) &&
  isObject(v.greens) &&
  Object.values(v.greens).every((g) => g !== null && isFix(g)) &&
  orNull(isTee)(v.tee);

const isSpot = (v: unknown) => isObject(v) && isNumber(v.lat) && isNumber(v.lon);
const isPlan = (v: Fields) => orNull(isSpot)(v.tee) && Array.isArray(v.spots) && v.spots.every(isSpot);

const isLine = (v: unknown) =>
  v === undefined || (Array.isArray(v) && v.every((run) => Array.isArray(run) && run.length % 2 === 0 && run.every(isNumber)));
const isTags = (v: unknown) => v === undefined || (isObject(v) && Object.values(v).every(isText));
const isMember = (v: unknown) => isObject(v) && isText(v.type) && isNumber(v.ref) && isLine(v.line);
/** One piece of a saved map (src/course/pack.ts). */
const isElement = (v: unknown) =>
  isObject(v) &&
  isText(v.type) &&
  isNumber(v.id) &&
  isTags(v.tags) &&
  isLine(v.line) &&
  (v.members === undefined || (Array.isArray(v.members) && v.members.every(isMember)));
const isCourse = (v: Fields) =>
  v.format === 1 && isText(v.name) && isNumber(v.downloadedAt) && Array.isArray(v.elements) && v.elements.every(isElement);

/** Ground heights for a course (src/conditions/elevation.ts). */
const isHeights = (v: Fields) =>
  v.format === 1 &&
  [v.south, v.west, v.stepLat, v.stepLon, v.cols].every(isNumber) &&
  (v.cols as number) >= 2 &&
  Array.isArray(v.heights) &&
  v.heights.length % (v.cols as number) === 0 &&
  v.heights.every(isNumber);

/** Whether a saved item from a backup is complete enough for the app to open it. */
export function isUsable(collection: string, id: string, value: unknown): boolean {
  if (!isObject(value)) return false;
  if (collection === 'clubs') return value.id === id && isClub(value);
  if (collection === 'rounds') return value.id === id && isRound(value);
  if (collection === 'courses') return value.id === id && isCourse(value);
  if (collection === 'courseNotes') return value.id === id && isNotes(value);
  if (collection === 'holePlans') return value.id === id && isPlan(value);
  if (collection === 'elevation') return value.id === id && isHeights(value);
  return true;
}
