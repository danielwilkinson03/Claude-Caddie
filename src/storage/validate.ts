type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const orNull = (test: (v: unknown) => boolean) => (v: unknown) => v === null || test(v);
const isText = (v: unknown) => typeof v === 'string';

const isFix = orNull((v) => isObject(v) && [v.lat, v.lon, v.accuracyM, v.at].every(isNumber));
const isHole = (v: unknown) => isObject(v) && isNumber(v.number) && isNumber(v.par);
const isScore = (v: unknown) =>
  isObject(v) && orNull(isNumber)(v.strokes) && orNull(isNumber)(v.putts) && isNumber(v.penalties);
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
  v.shots.every(isShot);

/** Whether a saved item from a backup is complete enough for the app to open it. */
export function isUsable(collection: string, id: string, value: unknown): boolean {
  if (!isObject(value)) return false;
  if (collection === 'clubs') return value.id === id && isClub(value);
  if (collection === 'rounds') return value.id === id && isRound(value);
  return true;
}
