import { useMemo, useState } from 'react';
import { savedPlace } from './insights';
import { store, useDoc, useList } from '../storage/store';
import type { GamePart, Goal, Round } from '../types';
import { Choice } from '../ui/Choice';
import { Icon } from '../ui/icons';
import { remember } from '../ui/remember';
import { Sheet } from '../ui/Sheet';
import { firstTarget, focusProgress, GOAL_ID, goalName, goalProgress, MEASURES, type FocusProgress } from './goal';
import { formatIndex } from './handicap';
import { finishedRounds, plural } from './stats';
import { GAME_PARTS, strokesGained } from './strokesGained';

/** Which page of the statistics is open. */
export const STATS_PART = 'stats part';

const useGoal = () => useDoc('goals', GOAL_ID);

/** One line on the home screen. Nothing shows until he sets a goal. */
export function GoalGlance({ onOpen }: { onOpen: () => void }) {
  const goal = useGoal();
  const rounds = useList('rounds');
  if (!goal) return null;
  const open = () => {
    remember(STATS_PART, 'overview');
    onOpen();
  };
  return (
    <button className="btn item" onClick={open}>
      <span className="grow">
        Goal: {goalName(goal).toLowerCase()}
        <small className="muted">
          {goal.focus ? `Working on ${GAME_PARTS[goal.focus].toLowerCase()}` : describe(goal, rounds)}
        </small>
      </span>
      <Icon name="next" />
    </button>
  );
}

function describe(goal: Goal, rounds: Round[]): string {
  const p = goalProgress(goal, rounds);
  if (p.kind === 'handicap') {
    if (p.index === null) return 'Your handicap estimate needs more rounds first.';
    return p.reached ? `You're there. Your estimate is ${formatIndex(p.index)}.` : `Your estimate is ${formatIndex(p.index)} now.`;
  }
  if (p.best === null) return 'Finish a full 18 holes to see how close you are.';
  const best = `Your best is ${p.best}.`;
  if (!p.reached) return `${best} ${p.best - goal.target === 1 ? 'One stroke' : `${p.best - goal.target} strokes`} to go.`;
  return `${best} You did it in ${p.reachedInLastFive} of your last ${plural(p.lastFive, 'full round')}.`;
}

export function GoalCard({ rounds }: { rounds: Round[] }) {
  const goal = useGoal();
  const [editing, setEditing] = useState(false);
  return (
    <section className="stats panel">
      <h2>Your goal</h2>
      {goal ? (
        <>
          <p className="goal-name">{goalName(goal)}</p>
          <p>{describe(goal, rounds)}</p>
          {goal.focus && <Focus focus={goal.focus} progress={focusProgress(goal.focus, goal.setAt, rounds)} />}
        </>
      ) : (
        <p>Pick a score or handicap to aim for, and one part of your game to work on.</p>
      )}
      <button className="btn" onClick={() => setEditing(true)}>
        {goal ? 'Change goal' : 'Set a goal'}
      </button>
      {editing && <GoalSheet goal={goal} rounds={rounds} onClose={() => setEditing(false)} />}
    </section>
  );
}

const VERDICT = {
  better: 'It is getting better.',
  worse: 'It has got worse.',
  unclear: 'No clear change yet. The difference could just be luck.',
};

function Focus({ focus, progress }: { focus: GamePart; progress: FocusProgress }) {
  const { name, percent } = MEASURES[focus];
  const show = (n: number) => (percent ? `${Math.round(n)}%` : n.toFixed(1));
  return (
    <>
      <p>
        Working on <b>{GAME_PARTS[focus].toLowerCase()}</b>.
      </p>
      {progress.change ? (
        <>
          <table>
            <thead>
              <tr>
                <th>{name}</th>
                <th>Before</th>
                <th>Since</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Average round</td>
                <td>{show(progress.change.before)}</td>
                <td>
                  <b>{show(progress.change.since)}</b>
                </td>
              </tr>
            </tbody>
          </table>
          <p>{VERDICT[progress.change.verdict]}</p>
        </>
      ) : (
        <p>
          {plural(progress.roundsNeeded, 'more round')} with this recorded will show whether it is improving. It is judged by:{' '}
          {name.toLowerCase()}.
        </p>
      )}
    </>
  );
}

const KINDS = [['score', 'Score'], ['handicap', 'Handicap']] as const;
const LIMITS = { score: [59, 149], handicap: [0, 54] } as const;

function GoalSheet({ goal, rounds, onClose }: { goal: Goal | undefined; rounds: Round[]; onClose: () => void }) {
  const [kind, setKind] = useState<Goal['kind']>(goal?.kind ?? 'score');
  const [target, setTarget] = useState(() => goal?.target ?? firstTarget('score', rounds));
  const [focus, setFocus] = useState<GamePart | null>(goal?.focus ?? null);
  const suggested = useMemo(() => {
    const { standsOut, biggest } = strokesGained(finishedRounds(rounds).slice(0, 20), savedPlace);
    return standsOut ?? biggest;
  }, [rounds]);
  const [low, high] = LIMITS[kind];
  const step = (by: number) => setTarget((t) => Math.min(high, Math.max(low, t + by)));
  const save = () => {
    // Progress is counted from when he chose what to work on, so a new target alone doesn't restart it.
    const setAt = goal && goal.focus === focus ? goal.setAt : Date.now();
    void store.put('goals', GOAL_ID, { id: GOAL_ID, kind, target, focus, setAt });
    onClose();
  };
  return (
    <Sheet title="Your goal" onClose={onClose}>
      <Choice
        label="Kind of goal"
        options={KINDS}
        value={kind}
        onChange={(next) => {
          if (next === kind) return;
          setKind(next);
          setTarget(goal?.kind === next ? goal.target : firstTarget(next, rounds));
        }}
      />
      <div className="goal-step">
        <button className="btn" aria-label="Lower" disabled={target <= low} onClick={() => step(-1)}>
          −
        </button>
        <b role="status">{goalName({ kind, target })}</b>
        <button className="btn" aria-label="Higher" disabled={target >= high} onClick={() => step(1)}>
          +
        </button>
      </div>
      <h2>Work on one thing</h2>
      <p className="muted">
        {suggested
          ? `${GAME_PARTS[suggested]} looks like the best place to start, from your marked shots.`
          : 'The app suggests one once 18 holes have every shot and first putt recorded. Until then, pick what you like.'}
      </p>
      <div className="goal-parts">
        {(Object.keys(GAME_PARTS) as GamePart[]).map((part) => (
          <button key={part} className={`btn${focus === part ? ' on' : ''}`} aria-pressed={focus === part} onClick={() => setFocus(focus === part ? null : part)}>
            {GAME_PARTS[part]}
            {part === suggested && <small>Suggested</small>}
          </button>
        ))}
      </div>
      <button className="btn primary" onClick={save}>
        Save goal
      </button>
      {goal && (
        <button
          className="btn quiet danger"
          onClick={() => {
            void store.delete('goals', GOAL_ID);
            onClose();
          }}
        >
          Remove goal
        </button>
      )}
    </Sheet>
  );
}
