type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const orNull = (test: (v: unknown) => boolean) => (v: unknown) => v === null || test(v);
const isText = (v: unknown) => typeof v === 'string';

const isYesNo = (v: unknown) => typeof v === 'boolean';
const isOneOf = (...options: string[]) => (v: unknown) => isText(v) && options.includes(v as string);
/** An object whose every value passes, such as scores by hole number. */
const isEach = (test: (v: unknown) => boolean) => (v: unknown) => isObject(v) && Object.values(v).every(test);

const isFix = orNull(
  (v) => isObject(v) && [v.lat, v.lon, v.accuracyM, v.at].every(isNumber) && (v.tapped === undefined || isYesNo(v.tapped)),
);
const isSpot = (v: unknown) => isObject(v) && isNumber(v.lat) && isNumber(v.lon);
const isHole = (v: unknown) => isObject(v) && isNumber(v.number) && isNumber(v.par);
const optional = (test: (v: unknown) => boolean) => (v: unknown) => v === undefined || v === null || test(v);
const isFirstPutt = isOneOf('under5', '5to10', '10to20', '20to40', 'over40');
const isDebrief = (v: unknown) => isObject(v) && [v.feltGood, v.costMe, v.howIWas].every(isText);
const isPlayer = (v: unknown) => isObject(v) && isText(v.id) && isText(v.name) && isNumber(v.strokesGiven);
const isGroup = (v: unknown) =>
  isObject(v) &&
  Array.isArray(v.players) &&
  v.players.every(isPlayer) &&
  isEach(isEach(isNumber))(v.scores) &&
  isNumber(v.myStrokesGiven) &&
  Array.isArray(v.games) &&
  v.games.every(isOneOf('skins', 'match', 'nassau'));
const isTee = (v: unknown) => isObject(v) && isNumber(v.rating) && isNumber(v.slope);
const isWeather = (v: unknown) =>
  isObject(v) && [v.at, v.tempF, v.windMph, v.windFromDeg].every(isNumber) && orNull(isNumber)(v.gustMph);
const isFairway = (v: unknown) => v === 'hit' || v === 'left' || v === 'right';
const isScore = (v: unknown) =>
  isObject(v) && orNull(isNumber)(v.strokes) && orNull(isNumber)(v.putts) && isNumber(v.penalties) &&
  optional(isFairway)(v.fairway) && optional(isFirstPutt)(v.firstPutt);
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
  optional(isWeather)(v.weather) &&
  optional(isDebrief)(v.debrief) &&
  (v.flags === undefined || isEach(isSpot)(v.flags)) &&
  optional(isGroup)(v.group);
const isNotes = (v: Fields) =>
  isText(v.name) &&
  Array.isArray(v.holes) &&
  v.holes.every(isHole) &&
  isObject(v.greens) &&
  Object.values(v.greens).every((g) => g !== null && isFix(g)) &&
  orNull(isTee)(v.tee);

const isGoal = (v: Fields) =>
  isOneOf('handicap', 'score')(v.kind) &&
  isNumber(v.target) &&
  orNull(isOneOf('driving', 'approach', 'shortGame', 'putting'))(v.focus) &&
  isNumber(v.setAt);
const isAdvice = (v: Fields) =>
  isOneOf('hole', 'focus', 'practice')(v.kind) &&
  isText(v.text) &&
  orNull(isText)(v.courseId) &&
  orNull(isNumber)(v.hole) &&
  isNumber(v.savedAt);
const isTilt = orNull((v) => isObject(v) && isNumber(v.downhillDeg) && isNumber(v.percent));
const isSlopes = (v: Fields) => v.format === 1 && isNumber(v.fetchedAt) && isEach(isTilt)(v.greens);
/** Any switch may be missing, because settings fill in what isn't saved. */
const isSettings = isEach(isYesNo);

const isPlan = (v: Fields) => orNull(isSpot)(v.tee) && Array.isArray(v.spots) && v.spots.every(isSpot) && optional(isNumber)(v.savedAt);

const isEdge = (v: unknown) => Array.isArray(v) && v.length >= 3 && v.every(isSpot);
const isPlaced = (v: unknown) => isObject(v) && orNull(isSpot)(v.tee) && Array.isArray(v.bends) && v.bends.every(isSpot) && isEdge(v.green) && optional(isYesNo)(v.unchecked);
const isPlacedHazard = (v: unknown) => isObject(v) && isNumber(v.id) && isOneOf('bunker', 'water')(v.kind) && isEdge(v.edge);
const isDrawing = (v: Fields) =>
  v.format === 1 &&
  (v.count === null || [9, 18, 27, 36].includes(v.count as number)) &&
  isEach(isPlaced)(v.holes) &&
  Array.isArray(v.hazards) &&
  v.hazards.every(isPlacedHazard);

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
  if (collection === 'courseDrawings') return value.id === id && isDrawing(value);
  if (collection === 'holePlans') return value.id === id && isPlan(value);
  if (collection === 'goals') return value.id === id && isGoal(value);
  if (collection === 'advice') return value.id === id && isAdvice(value);
  if (collection === 'greenSlopes') return value.id === id && isSlopes(value);
  if (collection === 'settings') return isSettings(value);
  if (collection === 'elevation') return value.id === id && isHeights(value);
  return true;
}
