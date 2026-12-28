import { HoleMap } from '../course';
import { useCourse } from '../course/saved';
import { store, useList } from '../storage/store';
import type { Round } from '../types';
import { Screen } from '../ui/Screen';
import { shotsOn } from './round';
import { ScoreFields } from './ScoreFields';
import { ShotsPanel } from './ShotList';

/** One hole of a finished round: where the shots went, and a way to fix anything entered wrong. */
export function HoleEditor({
  round, hole: number, onHole, onBack,
}: {
  round: Round;
  hole: number;
  onHole: (hole: number) => void;
  onBack: () => void;
}) {
  const clubs = useList('clubs');
  const mapped = !!useCourse(round.courseId)?.holes.find((h) => h.number === number)?.line;
  const order = [...round.holes].sort((a, b) => a.number - b.number);
  const index = order.findIndex((h) => h.number === number);
  const hole = order[index]!;
  const update = (change: (latest: Round) => Round) => {
    const latest = store.get('rounds', round.id);
    if (latest) void store.put('rounds', round.id, change(latest));
  };
  const step = (by: number, label: string) => (
    <button className="btn" disabled={!order[index + by]} onClick={() => onHole(order[index + by]!.number)}>
      {label}
    </button>
  );
  return (
    <Screen title={`Hole ${number}`} onBack={onBack}>
      {mapped && (
        <div className="review-map">
          <HoleMap courseId={round.courseId} hole={number} position={null} shots={shotsOn(round, number)} />
        </div>
      )}
      <h2>Score</h2>
      <ScoreFields round={round} hole={hole} update={update} />
      <h2>Shots</h2>
      <ShotsPanel round={round} hole={number} clubs={clubs} update={update} />
      <div className="row">
        {step(-1, '‹ Previous')}
        {step(1, 'Next ›')}
      </div>
    </Screen>
  );
}
