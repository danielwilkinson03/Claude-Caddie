import type { Club, HoleScore, Round, Shot } from '../types'
import { distanceYards } from '../course/geo'

// Everything Claude is told about the game is worked out here, in app code.
// Rules: every distance lives under a key containing "Yards" (the distance guard
// relies on it), and GPS coordinates never leave the phone.

/** Worse GPS than this at either end and a shot length is treated as unknown. */
export const MAX_SHOT_ACCURACY_M = 15
/** Fewer measured shots than this and a club's numbers are flagged as unreliable. */
export const ENOUGH_SHOTS = 8

export function shotYards(shot: Shot): number | null {
  if (!shot.start || !shot.end) return null
  if (shot.start.accuracyM > MAX_SHOT_ACCURACY_M || shot.end.accuracyM > MAX_SHOT_ACCURACY_M) return null
  return Math.round(distanceYards(shot.start, shot.end))
}

function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  const high = Math.ceil(at)
  return Math.round(sorted[low] + (sorted[high] - sorted[low]) * (at - low))
}

const mean = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null

export function clubStats(clubs: Club[], rounds: Round[]) {
  const shots = rounds.flatMap((r) => r.shots)
  return clubs
    .filter((club) => !club.retired)
    .map((club) => {
      const lengths = shots
        .filter((s) => s.club === club.id)
        .map(shotYards)
        .filter((y): y is number => y !== null)
        .sort((a, b) => a - b)
      return {
        club: club.name,
        enteredCarryYards: club.carryYards,
        measuredShots: lengths.length,
        enoughShotsToTrust: lengths.length >= ENOUGH_SHOTS,
        ...(lengths.length > 0 && {
          medianTotalYards: quantile(lengths, 0.5),
          middleHalfFromYards: quantile(lengths, 0.25),
          middleHalfToYards: quantile(lengths, 0.75),
        }),
      }
    })
}

interface PlayedHole {
  number: number
  par: number
  strokes: number
  score: HoleScore
}

function playedHoles(round: Round): PlayedHole[] {
  return round.holes.flatMap((hole) => {
    const score = round.scores[hole.number]
    return score && score.strokes !== null
      ? [{ number: hole.number, par: hole.par, strokes: score.strokes, score }]
      : []
  })
}

/** Reached the green with two putts left for par. Null when putts weren't recorded. */
function greenInRegulation(hole: PlayedHole): boolean | null {
  return hole.score.putts === null ? null : hole.strokes - hole.score.putts <= hole.par - 2
}

function scoring(holes: PlayedHole[]) {
  const withPutts = holes.filter((h) => h.score.putts !== null)
  const toPar = (list: PlayedHole[]) => mean(list.map((h) => h.strokes - h.par))
  return {
    holesScored: holes.length,
    averageToParPerHole: toPar(holes),
    averageToParOnPar3s: toPar(holes.filter((h) => h.par === 3)),
    averageToParOnPar4s: toPar(holes.filter((h) => h.par === 4)),
    averageToParOnPar5s: toPar(holes.filter((h) => h.par === 5)),
    birdiesOrBetter: holes.filter((h) => h.strokes < h.par).length,
    pars: holes.filter((h) => h.strokes === h.par).length,
    bogeys: holes.filter((h) => h.strokes === h.par + 1).length,
    doublesOrWorse: holes.filter((h) => h.strokes >= h.par + 2).length,
    penalties: holes.reduce((sum, h) => sum + h.score.penalties, 0),
    holesWithPuttsRecorded: withPutts.length,
    averagePuttsPerHole: mean(withPutts.map((h) => h.score.putts ?? 0)),
    threePuttsOrWorse: withPutts.filter((h) => (h.score.putts ?? 0) >= 3).length,
    greensInRegulation: withPutts.filter((h) => greenInRegulation(h)).length,
  }
}

const day = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function roundSummary(round: Round) {
  const holes = playedHoles(round)
  const strokes = holes.reduce((sum, h) => sum + h.strokes, 0)
  const par = holes.reduce((sum, h) => sum + h.par, 0)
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
  }
}

export function gameStats(rounds: Round[]) {
  const finished = rounds.filter((r) => r.finishedAt !== null).sort((a, b) => b.startedAt - a.startedAt)
  return {
    finishedRounds: finished.length,
    allRounds: scoring(finished.flatMap(playedHoles)),
    lastFiveRounds: scoring(finished.slice(0, 5).flatMap(playedHoles)),
    recentRounds: finished.slice(0, 20).map((r) => {
      const { roundId, date, course, holesScored, totalStrokes, toPar } = roundSummary(r)
      return { roundId, date, course, holesScored, totalStrokes, toPar }
    }),
  }
}

function describeShots(shots: Shot[], clubs: Club[]) {
  const names = new Map(clubs.map((c) => [c.id, c.name]))
  return [...shots]
    .sort((a, b) => a.at - b.at)
    .map((shot) => ({
      club: shot.club === null ? 'not recorded' : (names.get(shot.club) ?? 'removed club'),
      measuredYards: shotYards(shot),
    }))
}

export function roundDetail(round: Round, clubs: Club[]) {
  return {
    ...roundSummary(round),
    holes: round.holes.map((hole) => {
      const score = round.scores[hole.number]
      const played = score && score.strokes !== null ? { ...hole, strokes: score.strokes, score } : null
      return {
        hole: hole.number,
        par: hole.par,
        strokes: score?.strokes ?? null,
        putts: score?.putts ?? null,
        penalties: score?.penalties ?? 0,
        greenInRegulation: played ? greenInRegulation(played) : null,
        shots: describeShots(round.shots.filter((s) => s.hole === hole.number), clubs),
      }
    }),
  }
}

/** What Claude needs to answer a question asked while standing on a hole. */
export function currentHole(round: Round, holeNumber: number, clubs: Club[], rounds: Round[]) {
  const hole = round.holes.find((h) => h.number === holeNumber)
  const { toPar, holesScored } = roundSummary(round)
  return {
    course: round.courseName,
    hole: holeNumber,
    par: hole?.par ?? null,
    strokeIndex: hole?.strokeIndex ?? null,
    scoreSoFar: { toPar, holesScored },
    shotsOnThisHole: describeShots(round.shots.filter((s) => s.hole === holeNumber), clubs),
    clubs: clubStats(clubs, rounds),
  }
}
