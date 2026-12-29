import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { roundDetail, roundSummary } from '../claude/gameData';
import { buildDocs } from '../claude/link';
import { holesOf } from '../stats/fakeRounds';
import type { Group, Round } from '../types';
import {
  friendsMissing, cardOf, changeGroup, describeMatch, groupLike, missingScores, readHandicaps, readStrokes, results, setFriendScore, strokesGiven, tidyGroup, totalText, withHandicaps,
} from './games';

// Made-up golfers and scores.
const group = (change: Partial<Group> = {}): Group => ({
  players: [{ id: 'a', name: 'Ann', strokesGiven: 0 }],
  scores: {},
  myStrokesGiven: 0,
  games: ['skins', 'match', 'nassau'],
  ...change,
});

/** Scores by golfer from the first hole on. A null is a hole with no score. */
function play(mine: (number | null)[], friends: Record<string, (number | null)[]>, change: Partial<Group> = {}, count = 18): Round {
  const scores = Object.fromEntries(
    Object.entries(friends).map(([id, list]) => [id, Object.fromEntries(list.flatMap((s, i) => (s === null ? [] : [[i + 1, s]])))]),
  );
  return {
    id: 'r', courseId: null, courseName: 'Example Links', startedAt: 0, finishedAt: null, currentHole: 1, shots: [],
    holes: holesOf(count),
    scores: Object.fromEntries(mine.map((strokes, i) => [i + 1, { strokes, putts: null, penalties: 0 }])),
    group: group({ scores, ...change }),
  };
}
const skinsOf = (round: Round) => {
  const s = results(round)!.skins!;
  return { won: Object.fromEntries(s.won.map((w) => [w.golfer.name, w.skins])), carried: s.carried, through: s.through, over: s.over };
};
const matchOf = (round: Round) => describeMatch(results(round)!.match![0]!.match, 'Ann');
const same = (n: number, of = 4) => Array<number>(n).fill(of);

describe('skins', () => {
  const three = { players: [{ id: 'a', name: 'Ann', strokesGiven: 0 }, { id: 'b', name: 'Bob', strokesGiven: 0 }] };
  it('carries tied holes over to the next one won outright', () => {
    const round = play([4, 4, 5, 3], { a: [4, 5, 4, 5], b: [5, 4, 4, 5] }, three);
    expect(skinsOf(round)).toEqual({ won: { You: 4, Ann: 0, Bob: 0 }, carried: 0, through: 4, over: false });
  });
  it('stops at a hole without every score, because it could still carry', () => {
    const round = play([4, 4, 3], { a: [5, null, 4], b: [5, 4, 4] }, three);
    expect(skinsOf(round)).toEqual({ won: { You: 1, Ann: 0, Bob: 0 }, carried: 0, through: 1, over: false });
  });
  it('leaves skins unwon when the last hole is tied', () => {
    expect(skinsOf(play([...same(17), 5], { a: same(18, 5) }))).toMatchObject({ won: { You: 17, Ann: 0 }, carried: 1, over: true });
  });
  it('has nothing to count before the first hole', () => {
    expect(skinsOf(play([], {}))).toEqual({ won: { You: 0, Ann: 0 }, carried: 0, through: null, over: false });
  });
});

describe('match play', () => {
  it.each([
    ['Not started', [], []],
    ['Level after 1', [4], [4]],
    ["You're 1 up after 2", [4, 4], [4, 5]],
    ['Ann is 2 up after 2', [5, 5], [4, 4]],
    ['You won 3 & 2', [...same(3), ...same(15, 5)], same(18, 5)],
    ['Ann won 10 & 8', same(18, 5), same(18)],
    ['You won 1 up', [...same(17), 4], [...same(17), 5]],
    ['You won 2 up', [4, ...same(16), 4], [5, ...same(16), 5]],
    ['Tied', same(18), same(18)],
  ])('%s', (text, mine, ann) => {
    expect(matchOf(play(mine, { a: ann }))).toBe(text);
  });
  it('counts a hole without both scores as still to play', () => {
    expect(results(play([4, 4, 4], { a: [5, null, 5] }))!.match![0]!.match).toEqual({ lead: 2, played: 2, left: 16 });
  });
  it('follows playing order when the round started on another hole', () => {
    const round = play([...same(9, 5), ...same(9)], { a: [...same(9), ...same(9, 5)] });
    const turned = { ...round, holes: [...round.holes.slice(9), ...round.holes.slice(0, 9)] };
    // Nine up after nine is not yet won, and then every hole is lost.
    expect(matchOf(turned)).toBe('Tied');
  });
});

describe('Nassau', () => {
  it('is three matches: front, back and overall', () => {
    const { nassau } = results(play([...same(9), ...same(9, 5)], { a: [5, ...same(8), 4, ...same(8, 5)] }))!;
    const { front, back, overall } = nassau![0]!.nassau;
    expect([front, back, overall].map((m) => describeMatch(m, 'Ann'))).toEqual(['You won 1 up', 'Ann won 1 up', 'Tied']);
  });
  it('needs all 18 holes', () => expect(results(play([4], { a: [4] }, {}, 9))!.nassau).toBeNull());
});

describe('strokes given', () => {
  const given = (mine: number, ann: number, count = 18) =>
    strokesGiven(play([], {}, { myStrokesGiven: mine, players: [{ id: 'a', name: 'Ann', strokesGiven: ann }] }, count))!;
  const holesWith = (get: ReturnType<typeof given>, id: string, n: number, count = 18) =>
    holesOf(count).filter((h) => get(id, h.number) === n).map((h) => h.strokeIndex);

  it('go on the hardest holes, and only the difference counts', () => {
    const get = given(12, 15);
    expect(holesWith(get, 'a', 1).sort()).toEqual([1, 2, 3]);
    expect(holesWith(get, 'me', 0)).toHaveLength(18);
  });
  it('give two on a hole past 18', () => {
    const get = given(0, 20);
    expect(holesWith(get, 'a', 2).sort()).toEqual([1, 2]);
    expect(holesWith(get, 'a', 1)).toHaveLength(16);
  });
  it('go on the hardest of the nine holes played', () => {
    expect(holesWith(given(0, 2, 9), 'a', 1, 9).sort()).toEqual([1, 3]);
  });
  it('change who wins', () => {
    // Hole 1 is the 7th hardest and hole 2 the 3rd hardest.
    const round = play([4, 4], { a: [4, 4] }, { players: [{ id: 'a', name: 'Ann', strokesGiven: 3 }] });
    expect(matchOf(round)).toBe('Ann is 1 up after 2');
    expect(skinsOf(round).won).toEqual({ You: 0, Ann: 2 });
  });
  it('are never guessed when a hole handicap is missing or repeated', () => {
    const round = play([4], { a: [4] }, { myStrokesGiven: 2 });
    for (const strokeIndex of [undefined, 3]) {
      const holes = round.holes.map((h) => (h.number === 1 ? { ...h, strokeIndex } : h));
      expect(results({ ...round, holes })).toBeNull();
      expect(results({ ...round, holes, group: { ...round.group!, myStrokesGiven: 0 } })).not.toBeNull();
    }
  });
});

describe('a friend without a score on the hole just left', () => {
  const two = { players: [{ id: 'a', name: 'Ann', strokesGiven: 0 }, { id: 'b', name: 'Bob', strokesGiven: 0 }] };
  const names = (round: Round, hole: number) => friendsMissing(round, hole).map((p) => p.name);
  it('is asked about, unless his scores are never entered', () => {
    expect(names(play([4], { a: [5] }, two), 1)).toEqual(['Bob']);
    expect(names(play([4, 4], { a: [5] }, two), 2)).toEqual(['Ann']);
  });
  it('is asked about on whichever hole they start', () => {
    expect(names(play([null, null, 4], {}, two), 3)).toEqual(['Ann', 'Bob']);
    expect(names(play([null, null, 4, 4], {}, two), 4)).toEqual([]);
  });
  it('is nobody in a round played alone', () => {
    expect(friendsMissing({ ...play([4], {}), group: null }, 1)).toEqual([]);
  });
});

describe('the group', () => {
  it('sets and clears a score without touching his own', () => {
    const round = play([4], {});
    const scored = setFriendScore(round, 'a', 1, 6);
    expect(scored.scores).toBe(round.scores);
    expect(totalText(cardOf(scored, 'a'))).toBe('6 (+2)');
    expect(setFriendScore(scored, 'a', 1, null).group!.scores).toEqual({ a: {} });
    expect(setFriendScore(round, 'gone', 1, 4)).toBe(round);
  });
  it('keeps scores when names and games change, and drops only those of someone removed', () => {
    const round = play([4], { a: [5], b: [6] }, { players: [{ id: 'a', name: 'Ann', strokesGiven: 0 }, { id: 'b', name: 'Bob', strokesGiven: 0 }] });
    const next = changeGroup(round, group({ players: [{ id: 'a', name: ' Anna ', strokesGiven: 2 }], games: [] }));
    expect(next.group).toEqual({ players: [{ id: 'a', name: 'Anna', strokesGiven: 2 }], scores: { a: { 1: 5 } }, myStrokesGiven: 0, games: [] });
    expect(changeGroup(round, group({ players: [] })).group).toBeNull();
  });
  it('starts from the last group, without its scores', () => {
    expect(groupLike(group({ scores: { a: { 1: 4 } } }), 'x')).toEqual(group());
    expect(tidyGroup(groupLike(null, 'x'))!.players).toEqual([{ id: 'x', name: 'Friend 1', strokesGiven: 0 }]);
  });
  it('lists holes passed without a score', () => {
    const missing = missingScores(play([4, null, 4], { a: [4, 4] }));
    expect(missing.map((m) => [m.golfer.name, m.holes])).toEqual([['You', [2]], ['Ann', [3]]]);
  });
});

describe('hole handicaps', () => {
  const holes = holesOf(9).map(({ number, par }) => ({ number, par }));
  const typed = ['1', '3', '5', '7', '9', '11', '13', '15', '17'];
  it('are read in order', () => expect(readHandicaps(holes, typed)).toEqual({ holes: holes.map((h, i) => ({ ...h, strokeIndex: 2 * i + 1 })) }));
  it('must be whole, 1 to 18 and all different', () => {
    expect(readHandicaps(holes, ['', ...typed.slice(1)])).toEqual({ problem: 'Hole 1 needs a handicap from 1 to 18.' });
    expect(readHandicaps(holes, ['19', ...typed.slice(1)])).toHaveProperty('problem');
    expect(readHandicaps(holes, ['3', ...typed.slice(1)])).toEqual({ problem: 'Handicap 3 is on two holes. Each hole has its own.' });
  });
});

describe('what he types and what is kept', () => {
  it.each([['12', 12], ['12.4', 12], ['1,5', 2], ['-2', 0], ['', 0], ['abc', 0], ['99', 54]])('%s is %i strokes', (text, strokes) =>
    expect(readStrokes(text)).toBe(strokes),
  );
  it('keeps hole handicaps without changing or confirming a par', () => {
    const notes = { id: 'way/1', name: 'Example Links', holes: [{ number: 1, par: 5, strokeIndex: 9 }], greens: {}, tee: null };
    const holes = [1, 2, 3].map((number) => ({ number, par: 4, strokeIndex: number }));
    expect(withHandicaps(notes, holes, (hole) => (hole === 2 ? 3 : null)).holes).toEqual([
      { number: 1, par: 5, strokeIndex: 1 },
      { number: 2, par: 3, strokeIndex: 2 },
    ]);
  });
});

it('never tells Claude about friends', () => {
  const round = play([4], { a: [77] }, { players: [{ id: 'a', name: 'Annabel', strokesGiven: 0 }] });
  const told = JSON.stringify([roundSummary(round), roundDetail(round, []), buildDocs([round, { ...round, id: 'r2', finishedAt: 1 }], [])]);
  expect(told).toContain('Example Links');
  expect(told).not.toMatch(/Annabel|77|group|skins/);
});
