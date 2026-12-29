import { getNotes, markOf } from '../course/notes';
import { getCourse } from '../course/saved';
import { store } from '../storage/store';
import type { Round } from '../types';
import { bigNumbers, CAUSES } from './bigNumbers';
import { focusProgress, GOAL_ID, goalName, goalProgress, MEASURES } from './goal';
import { placeOn, type FindPlace } from './places';
import { finishedRounds } from './stats';
import { GAME_PARTS, strokesGained } from './strokesGained';

/** Uses the courses saved on this phone. */
export const savedPlace: FindPlace = (round, hole) =>
  placeOn(
    round.courseId ? getCourse(round.courseId) : null,
    round.courseId ? markOf(getNotes(round.courseId), hole) : null,
    round.flags?.[hole] ?? null,
    hole,
  );

/** The same answers the Stats screen gives, in words Claude can use. Holds strokes and counts only, never a distance. */
export function insightsForClaude(rounds: Round[]) {
  const recent = finishedRounds(rounds).slice(0, 20);
  const s = strokesGained(recent, savedPlace);
  const big = bigNumbers(recent, savedPlace);
  const goal = store.get('goals', GOAL_ID);
  const focus = goal?.focus;
  const progress = goal && focus ? focusProgress(focus, goal.setAt, rounds) : null;
  return {
    whereStrokesGo: {
      about:
        'Last 20 rounds. An estimate of strokes lost per 18 holes to a published tour average. "usualLost" is typical of golfers who lose the same in total. Lies are read from the course map.',
      holesPlayed: s.holesPlayed,
      holesWithEnoughRecorded: s.holesCounted,
      holesMissingFirstPuttLength: s.holesMissingFirstPutt,
      byPart: s.parts?.map(({ part, lost, usual }) => ({ part: GAME_PARTS[part], lost, usualLost: usual })) ?? null,
      ...(s.simple && { drivingLost: s.simple.driving, everythingAfterTheDriveLost: s.simple.afterTheDrive }),
      penaltyStrokesPer18Holes: s.penalties,
      worstAgainstUsual: s.standsOut && GAME_PARTS[s.standsOut],
    },
    doubleBogeysOrWorse: {
      about: 'Last 20 rounds. One hole can have several causes.',
      holes: big.count,
      per18Holes: big.per18Holes,
      causes: big.causes.map(({ cause, holes }) => ({ cause: CAUSES[cause], holes })),
      holesWithoutEnoughRecorded: big.notEnoughRecorded,
    },
    goal: goal
      ? {
          goal: goalName(goal),
          reached: goalProgress(goal, rounds).reached,
          workingOn: focus ? GAME_PARTS[focus] : null,
          ...(focus && progress && { measuredBy: MEASURES[focus].name, progress }),
        }
      : null,
  };
}
