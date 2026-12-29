// CLAUDE.md: "Never display a distance that Claude came up with."
// The prompt asks Claude to use only distances the app supplied, and this file enforces
// it: any other distance in an answer is taken out before it reaches the screen.

export interface KnownDistances {
  /** Distances the app calculated, in yards. */
  yards: Set<number>;
  /** Numbers Daniel typed himself, in whatever unit he meant. */
  typed: Set<number>;
}

export const LEFT_OUT = '[distance left out]';

const NUMBER = String.raw`\d[\d,]*(?:\.\d+)?`;
const ONES =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen';
const TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const WORD = `(?:${ONES}|${TENS}|hundred)`;
const WORDS = String.raw`\b(?:a )?${WORD}(?:(?:[\s-]+|\s+and\s+)${WORD})*`;
const JOIN = String.raw`[\s*_]*(?:-|–|—|/|to|and|or)[\s*_]*`;
const RANGE = `${NUMBER}(?:${JOIN}${NUMBER})*`;
const YARDS = 'yards?|yardage|yds?|y';
const OTHER_UNITS = 'met(?:er|re)s?|m|feet|foot|ft';
const PLACE = String.raw`(?:out\b|(?:in )?to (?:the |a )?(?:green|pin|flag|front|back|cent(?:er|re)|middle|hole|bunker|water|hazard)\b)`;

const WITH_UNIT = new RegExp(String.raw`(?<![\d.])(${RANGE}|${WORDS})[\s*_-]*(${YARDS}|${OTHER_UNITS})\b`, 'gi');
const TO_PLACE = new RegExp(String.raw`(?<![\d.])(${RANGE})(?=[\s*_]+${PLACE})`, 'gi');
const AFTER_VERB = new RegExp(
  String.raw`(\b(?:carry|carries|carrying|goes|go|plays|playing|hits? it|flies|yardage of|distance of)\b[\s*_]*(?:(?:about|around|roughly|like|is|of)[\s*_]*)?)(${RANGE})(?![\d%])`,
  'gi',
);
const SPOKEN = `(?:${ONES}|a)[\\s-]+(?:hundred|${TENS})(?:(?:[\\s-]+|\\s+and\\s+)(?:${ONES}|${TENS}))*`;
const NOT_A_DISTANCE = String.raw`(?!\s*(?:%|percent\b)|[\s*_]+(?:per|an?|every)[\s*_]+(?:18|nine|round|hole)\b|[\s*_]+(?:\w+[\s*_]+)?(?:strokes|shots|holes|putts|points|rounds|times|swings|balls|reps|minutes|seconds|hours|days)\b)`;
/** A bare number of this size is a yardage unless the words around it say it is a score or a count. */
const BARE = new RegExp(
  String.raw`(?<![\d.,$])(?<!(?:(?<!\b(?:a|the|your|this|that|each|every)\s)\bshot|\b(?:scored|broke|break|breaking|score (?:of|was|is)))[\s*_]+(?:an? |about |around )?)\b([1-6]\d\d|${SPOKEN})(?![\d%]|[.,]\d)\b${NOT_A_DISTANCE}`,
  'gi',
);
/** Shorter ones need words that make them a distance. */
const AWAY = new RegExp(String.raw`(?<![\d.])(${RANGE})(?=[\s*_]+(?:away|from (?:here|there)|club|left to)\b)`, 'gi');
const AFTER_PLACE = new RegExp(
  String.raw`(?<!\b(?:putting|putts|scoring)[\s*_]+)(\b(?:pin|flag|green|front|back|middle|bunker|water|averages?|distance)\b(?:'s|[\s*_]+(?:is|sits|at|of))?[\s*_]+(?:(?:about|around|roughly|only|just|at)[\s*_]+)*)(${RANGE})(?![\d%]|[.,]\d)${NOT_A_DISTANCE}`,
  'gi',
);
/** Numbers smaller than this without a unit are far more likely strokes or holes than yards. */
const SMALLEST_BARE_DISTANCE = 30;

const numbersIn = (text: string) => (text.match(new RegExp(NUMBER, 'g')) ?? []).map((n) => Number(n.replace(/,/g, '')));

export function removeUnknownDistances(text: string, known: KnownDistances): string {
  const ok = (value: number, inYards: boolean) => known.typed.has(value) || (inYards && known.yards.has(value));
  const bare = (range: string) => {
    const values = numbersIn(range);
    return values.every((n) => n < SMALLEST_BARE_DISTANCE || ok(n, true)) ? range : LEFT_OUT;
  };
  return text
    .replace(WITH_UNIT, (match, amount: string, unit: string) => {
      const values = numbersIn(amount);
      const inYards = new RegExp(`^(?:${YARDS})$`, 'i').test(unit);
      return values.length > 0 && values.every((n) => ok(n, inYards)) ? match : LEFT_OUT;
    })
    .replace(TO_PLACE, (range: string) => bare(range))
    .replace(AFTER_VERB, (_match, verb: string, range: string) => verb + bare(range))
    .replace(AWAY, (range: string) => bare(range))
    .replace(AFTER_PLACE, (_match, before: string, range: string) => before + bare(range))
    .replace(BARE, (amount: string) => {
      const values = numbersIn(amount);
      return values.length > 0 && values.every((n) => ok(n, true)) ? amount : LEFT_OUT;
    });
}

/**
 * While an answer is still arriving, a number at the very end might turn into a distance
 * ("150" then " yards"), so it is held back until enough text follows to judge it.
 */
export function holdBackUnfinishedNumber(text: string): string {
  const candidates = [...text.matchAll(new RegExp(`${RANGE}|${WORDS}`, 'gi'))];
  const last = candidates.at(-1);
  if (!last) return text;
  return text.length - (last.index + last[0].length) < 20 ? text.slice(0, last.index) : text;
}

/** Collects every number stored under a "...Yards" key. */
export function collectYards(value: unknown, into: Set<number>, underYards = false): void {
  if (typeof value === 'number') {
    if (underYards) into.add(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectYards(item, into, underYards));
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) collectYards(item, into, underYards || /yards/i.test(key));
  }
}

/** Collects the numbers in what he said about a round: his own answers, and how long a first putt looked to him. */
export function collectHisWords(value: unknown, into: Set<number>, his = false): void {
  if (typeof value === 'string') {
    if (his) collectTyped(value, into);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) collectHisWords(item, into, his || key === 'inHisOwnWords' || key === 'firstPuttJudgedByEye');
  }
}

export function collectTyped(text: string, into: Set<number>): void {
  numbersIn(text).forEach((n) => into.add(n));
}
