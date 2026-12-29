import { totals, toPar } from '../round/round';
import type { CourseNotes, GameKind, Group, HoleInfo, Player, Round } from '../types';

/** Scores for the group and the side games, with no screen code. Names and scores here never go to Claude. */

export const MOST_FRIENDS = 4;
export const ME = 'me';

export interface Golfer {
  id: string;
  name: string;
  strokesGiven: number;
}

/** Daniel first, then the others. */
export const golfersIn = (group: Group): Golfer[] => [{ id: ME, name: 'You', strokesGiven: group.myStrokesGiven }, ...group.players];

export function strokesOf(round: Round, golferId: string, hole: number): number | null {
  if (golferId === ME) return round.scores[hole]?.strokes ?? null;
  return round.group?.scores[golferId]?.[hole] ?? null;
}

/** Saves a friend's score on a hole, or clears it when `strokes` is null. */
export function setFriendScore(round: Round, playerId: string, hole: number, strokes: number | null): Round {
  const { group } = round;
  if (!group?.players.some((p) => p.id === playerId)) return round;
  const own = { ...group.scores[playerId] };
  if (strokes === null) delete own[hole];
  else own[hole] = strokes;
  return { ...round, group: { ...group, scores: { ...group.scores, [playerId]: own } } };
}

/** The friends still without a score on a hole he has left. One whose scores he never enters isn't asked about again. */
export function friendsMissing(round: Round, hole: number): Player[] {
  const first = Object.entries(round.scores).every(([h, s]) => Number(h) === hole || s.strokes === null);
  return (round.group?.players ?? []).filter(
    (p) => strokesOf(round, p.id, hole) === null && (first || Object.keys(round.group?.scores[p.id] ?? {}).length > 0),
  );
}

/** The round as if a friend had played it, so that a friend's card adds up the same way as Daniel's. */
export function cardOf(round: Round, playerId: string): Round {
  const scores = Object.fromEntries(
    Object.entries(round.group?.scores[playerId] ?? {}).map(([hole, strokes]) => [hole, { strokes, putts: null, penalties: 0 }]),
  );
  return { ...round, scores, shots: [] };
}

export function totalText(round: Round): string {
  const sum = totals(round);
  return sum.holesScored ? `${sum.strokes} (${toPar(sum.toPar)})` : '–';
}

/** An empty group for a new round, with the same people and games as last time when there is a last time. */
export function groupLike(last: Group | null | undefined, id: string): Group {
  if (!last?.players.length) return { players: [{ id, name: '', strokesGiven: 0 }], scores: {}, myStrokesGiven: 0, games: [] };
  return { ...last, scores: {} };
}

/** Tidies what he typed. Null when nobody is left in the group. */
export function tidyGroup(group: Group): Group | null {
  if (!group.players.length) return null;
  const players = group.players.map((p, i): Player => ({ ...p, name: p.name.trim() || `Friend ${i + 1}` }));
  const scores = Object.fromEntries(Object.entries(group.scores).filter(([id]) => players.some((p) => p.id === id)));
  return { ...group, players, scores };
}

/** Puts the edited people and games into the round, keeping the scores entered so far for everyone still in it. */
export function changeGroup(round: Round, edited: Group): Round {
  return { ...round, group: tidyGroup({ ...edited, scores: round.group?.scores ?? {} }) };
}

/** Whether anyone gets strokes, which is when hole handicaps matter. */
export const usesStrokes = (group: Group) =>
  group.games.length > 0 && new Set(golfersIn(group).map((g) => g.strokesGiven)).size > 1;

/** Each hole's place from hardest to easiest among the holes played. Null unless every hole has its own handicap. */
export function hardestFirst(holes: HoleInfo[]): Map<number, number> | null {
  const sorted = [...holes].sort((a, b) => (a.strokeIndex ?? 0) - (b.strokeIndex ?? 0));
  if (sorted.some((h) => !h.strokeIndex) || new Set(sorted.map((h) => h.strokeIndex)).size < holes.length) return null;
  return new Map(sorted.map((h, place) => [h.number, place]));
}

/**
 * Strokes each golfer gets on each hole. Everyone plays off the golfer with the fewest, so entering full handicaps
 * works too. Null when strokes are given but the hole handicaps that place them aren't known.
 */
export function strokesGiven(round: Round): ((golferId: string, hole: number) => number) | null {
  const golfers = round.group ? golfersIn(round.group) : [];
  const fewest = Math.min(...golfers.map((g) => g.strokesGiven));
  const gets = new Map(golfers.map((g) => [g.id, g.strokesGiven - fewest]));
  if ([...gets.values()].every((n) => n === 0)) return () => 0;
  const places = hardestFirst(round.holes);
  if (!places) return null;
  const count = round.holes.length;
  return (id, hole) => {
    const strokes = gets.get(id) ?? 0;
    return Math.floor(strokes / count) + (places.get(hole)! < strokes % count ? 1 : 0);
  };
}

type Net = (golferId: string, hole: number) => number | null;

export interface Skins {
  won: { golfer: Golfer; skins: number }[];
  /** Skins from tied holes that nobody has won yet. */
  carried: number;
  /** The last hole counted. Skins stop at the first hole without everyone's score, because a tie there would carry over. */
  through: number | null;
  /** Every hole is counted, so a carried skin stays unwon. */
  over: boolean;
}

function skins(round: Round, golfers: Golfer[], net: Net): Skins {
  const won = new Map(golfers.map((g) => [g.id, 0]));
  let carried = 0;
  let through: number | null = null;
  let counted = 0;
  for (const { number } of round.holes) {
    const scores = golfers.map((g) => ({ id: g.id, net: net(g.id, number) }));
    if (scores.some((s) => s.net === null)) break;
    const best = Math.min(...scores.map((s) => s.net!));
    const winners = scores.filter((s) => s.net === best);
    carried++;
    if (winners.length === 1) {
      won.set(winners[0]!.id, won.get(winners[0]!.id)! + carried);
      carried = 0;
    }
    through = number;
    counted++;
  }
  return { won: golfers.map((golfer) => ({ golfer, skins: won.get(golfer.id)! })), carried, through, over: counted === round.holes.length };
}

export interface Match {
  /** Holes Daniel is ahead. Below zero, the friend is. */
  lead: number;
  played: number;
  /** Holes still to come, including any without both scores. */
  left: number;
}

/** Match play stops once the lead is more than the holes left, as in "3 & 2". */
function match(holes: HoleInfo[], friendId: string, net: Net): Match {
  let lead = 0;
  let played = 0;
  for (const { number } of holes) {
    if (Math.abs(lead) > holes.length - played) break;
    const mine = net(ME, number);
    const theirs = net(friendId, number);
    if (mine === null || theirs === null) continue;
    lead += Math.sign(theirs - mine);
    played++;
  }
  return { lead, played, left: holes.length - played };
}

export function describeMatch({ lead, played, left }: Match, friend: string): string {
  const up = Math.abs(lead);
  if (!played) return 'Not started';
  if (up > left) return `${lead > 0 ? 'You' : friend} won ${left ? `${up} & ${left}` : `${up} up`}`;
  if (!left) return 'Tied';
  return `${lead === 0 ? 'Level' : lead > 0 ? `You're ${up} up` : `${friend} is ${up} up`} after ${played}`;
}

export interface Nassau {
  front: Match;
  back: Match;
  overall: Match;
}

export interface Results {
  skins?: Skins;
  match?: { friend: Player; match: Match }[];
  /** Null when the round isn't a full 18. */
  nassau?: { friend: Player; nassau: Nassau }[] | null;
}

/** Where every chosen game stands. Null when strokes are given but can't be placed on holes. */
export function results(round: Round): Results | null {
  const { group } = round;
  if (!group) return {};
  const given = strokesGiven(round);
  if (!given) return null;
  const net: Net = (id, hole) => {
    const strokes = strokesOf(round, id, hole);
    return strokes === null ? null : strokes - given(id, hole);
  };
  const plays = (kind: GameKind) => group.games.includes(kind);
  const front = round.holes.filter((h) => h.number <= 9);
  const back = round.holes.filter((h) => h.number > 9);
  return {
    ...(plays('skins') && { skins: skins(round, golfersIn(group), net) }),
    ...(plays('match') && { match: group.players.map((friend) => ({ friend, match: match(round.holes, friend.id, net) })) }),
    ...(plays('nassau') && {
      nassau:
        front.length === 9 && back.length === 9
          ? group.players.map((friend) => ({
              friend,
              nassau: { front: match(front, friend.id, net), back: match(back, friend.id, net), overall: match(round.holes, friend.id, net) },
            }))
          : null,
    }),
  };
}

/** Holes already passed where someone has no score, by golfer. */
export function missingScores(round: Round): { golfer: Golfer; holes: number[] }[] {
  if (!round.group) return [];
  const golfers = golfersIn(round.group);
  const has = (g: Golfer, hole: HoleInfo) => strokesOf(round, g.id, hole.number) !== null;
  const played = round.holes.map((h) => golfers.some((g) => has(g, h)));
  const passed = round.holes.slice(0, played.lastIndexOf(true) + 1);
  return golfers
    .map((golfer) => ({ golfer, holes: passed.filter((h) => !has(golfer, h)).map((h) => h.number) }))
    .filter((m) => m.holes.length > 0);
}

const MOST_STROKES = 54;
/** Whole strokes from what he typed: a handicap of 12.4 is 12 strokes. Anything that can't be strokes counts as none. */
export function readStrokes(text: string): number {
  const typed = Number(text.trim().replace(',', '.'));
  return typed > 0 ? Math.min(MOST_STROKES, Math.round(typed)) : 0;
}

/** Reads hole handicaps typed from a paper card, in the order of `holes`. */
export function readHandicaps(holes: HoleInfo[], typed: string[]): { holes: HoleInfo[] } | { problem: string } {
  const numbers = typed.map((t) => Number(t.trim() || NaN));
  const bad = holes.find((_, i) => !(Number.isInteger(numbers[i]) && numbers[i]! >= 1 && numbers[i]! <= 18));
  if (bad) return { problem: `Hole ${bad.number} needs a handicap from 1 to 18.` };
  const twice = numbers.find((n, i) => numbers.indexOf(n) !== i);
  if (twice !== undefined) return { problem: `Handicap ${twice} is on two holes. Each hole has its own.` };
  return { holes: holes.map((h, i) => ({ ...h, strokeIndex: numbers[i]! })) };
}

/**
 * Adds hole handicaps to what is kept about a course. `parOf` gives the par the course is known to have, or null when it
 * is only a guess: those holes are left out, because saving one would confirm its par.
 */
export function withHandicaps(notes: CourseNotes, holes: HoleInfo[], parOf: (hole: number) => number | null): CourseNotes {
  const kept = new Map(notes.holes.map((h) => [h.number, h]));
  for (const { number, strokeIndex } of holes) {
    const par = kept.get(number)?.par ?? parOf(number);
    if (par !== null) kept.set(number, { number, par, strokeIndex });
  }
  return { ...notes, holes: [...kept.values()].sort((a, b) => a.number - b.number) };
}
