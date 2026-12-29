import { missesForClaude, missPatterns } from '../clubs/misses';
import { holeHistory, historyForClaude } from '../course/history';
import { answersOf, FIRST_PUTTS, shotLength } from '../round/round';
import { formatIndex, handicap } from '../stats/handicap';
import {
  clubSpreads, finishedRounds, greenInRegulation, playedHoles, scoring, scoringOf, trend,
} from '../stats/stats';
import type { Club, Round, Shot } from '../types';

// Everything Claude is told about the game is worked out here, in app code.
// Rules: every distance lives under a key containing "Yards" (the distance guard
// relies on it), and GPS positions never leave the phone.

export function clubStats(clubs: Club[], rounds: Round[]) {
  const misses = missPatterns(clubs, rounds);
  return clubSpreads(clubs, rounds).map(({ club, shots, enough, yards }) => ({
    club: club.name,
    enteredCarryYards: club.carryYards,
    measuredShots: shots,
    enoughShotsToTrust: enough,
    ...(yards && { medianTotalYards: yards.median, middleHalfFromYards: yards.from, middleHalfToYards: yards.to }),
    missPattern: missesForClaude(misses.get(club.id)),
  }));
}

const day = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function roundSummary(round: Round) {
  const holes = playedHoles(round);
  const strokes = holes.reduce((sum, h) => sum + h.strokes, 0);
  const par = holes.reduce((sum, h) => sum + h.par, 0);
  return {
    roundId: round.id,
    date: day(round.startedAt),
    course: round.courseName,
    finished: round.finishedAt !== null,
    holesOnCourse: round.holes.length,
    totalStrokes: strokes,
    toPar: strokes - par,
    ...scoring(holes),
    shotsTracked: round.shots.length,
  };
}

const NOT_IN_HANDICAP = {
  'no-rating': 'no course rating and slope entered',
  'wrong-rating': 'the rating entered is for a different number of holes',
  'missing-scores': 'not every hole has a score',
};

/** The handicap written the way golfers write it, so a plus handicap can't be mistaken for a high one. */
export function handicapEstimate(rounds: Round[]) {
  const h = handicap(rounds);
  return {
    estimatedHandicapIndex: h.index === null ? null : formatIndex(h.index),
    official: false,
    ...(h.index === null && { moreHolesNeeded: h.holesNeeded }),
    roundsUsable: h.rounds.length,
    roundsAveraged: h.rounds.filter((r) => r.counts).length,
    includesNineHoleRounds: h.usesNineHoles,
    mayBeSlightlyHigh: h.guessedLimits,
    roundsLeftOut: Object.entries(h.leftOut)
      .filter(([, count]) => count > 0)
      .map(([why, count]) => ({ rounds: count, why: NOT_IN_HANDICAP[why as keyof typeof NOT_IN_HANDICAP] })),
  };
}

export function gameStats(rounds: Round[]) {
  // A round with shots but no scores is still listed, so Claude can look it up.
  const finished = rounds.filter((r) => r.finishedAt !== null).sort((a, b) => b.startedAt - a.startedAt);
  const scored = finishedRounds(rounds);
  return {
    finishedRounds: finished.length,
    handicap: handicapEstimate(rounds),
    allRounds: scoringOf(scored),
    lastTwentyRounds: scoringOf(scored.slice(0, 20)),
    lastFiveRounds: scoringOf(scored.slice(0, 5)),
    trend: trend(rounds),
    recentRounds: finished.slice(0, 20).map((r) => {
      const { roundId, date, course, holesScored, totalStrokes, toPar } = roundSummary(r);
      return { roundId, date, course, holesScored, totalStrokes, toPar };
    }),
  };
}

const NO_LENGTH = {
  open: 'still open: the ball has not been marked where it stopped',
  'no-gps': 'no GPS position',
  'weak-gps': 'GPS was too weak to measure',
  tapped: 'he showed one end on the map himself',
};

function describeShots(shots: Shot[], clubs: Club[]) {
  const names = new Map(clubs.map((c) => [c.id, c.name]));
  return [...shots]
    .sort((a, b) => a.at - b.at)
    .map((shot) => {
      const length = shotLength(shot);
      return {
        club: shot.club === null ? 'not recorded' : (names.get(shot.club) ?? 'removed club'),
        measuredYards: length.yards,
        ...(shot.mishit && { mishit: true }),
        ...(length.yards === null && { whyNotMeasured: NO_LENGTH[length.why] }),
      };
    });
}

export function roundDetail(round: Round, clubs: Club[]) {
  return {
    ...roundSummary(round),
    ...(answersOf(round).length > 0 && { inHisOwnWords: answersOf(round) }),
    holes: round.holes.map((hole) => {
      const score = round.scores[hole.number];
      const played = score && score.strokes !== null ? { ...hole, strokes: score.strokes, score } : null;
      return {
        hole: hole.number,
        par: hole.par,
        strokes: score?.strokes ?? null,
        putts: score?.putts ?? null,
        penalties: score?.penalties ?? 0,
        ...(score?.firstPutt && { firstPuttJudgedByEye: FIRST_PUTTS[score.firstPutt] }),
        ...(hole.par >= 4 && { fairway: score?.fairway ?? null }),
        greenInRegulation: played ? greenInRegulation(played) : null,
        shots: describeShots(
          round.shots.filter((s) => s.hole === hole.number),
          clubs,
        ),
      };
    }),
  };
}

/** What Claude needs to answer a question asked while standing on a hole. */
export function currentHole(round: Round, holeNumber: number, clubs: Club[], rounds: Round[]) {
  const hole = round.holes.find((h) => h.number === holeNumber);
  const { toPar, holesScored } = roundSummary(round);
  return {
    course: round.courseName,
    courseId: round.courseId,
    hole: holeNumber,
    par: hole?.par ?? null,
    strokeIndex: hole?.strokeIndex ?? null,
    scoreSoFar: { toPar, holesScored },
    shotsOnThisHole: describeShots(
      round.shots.filter((s) => s.hole === holeNumber),
      clubs,
    ),
    historyOnThisHole: historyForClaude(holeHistory(round.courseId, holeNumber, rounds)),
    clubs: clubStats(clubs, rounds),
  };
}
