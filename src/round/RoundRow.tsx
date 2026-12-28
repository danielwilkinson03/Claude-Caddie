import type { Round } from '../types';
import { toPar, totals } from './round';
import { RoundStrip } from './RoundStrip';

export const dateOf = (round: Round) =>
  new Date(round.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** One finished round in a list. */
export function RoundRow({ round, onOpen }: { round: Round; onOpen: () => void }) {
  const sum = totals(round);
  return (
    <button className="btn item round-row" onClick={onOpen}>
      <span className="grow">
        {round.courseName}
        <small className="muted">
          {dateOf(round)} · {sum.holesScored} {sum.holesScored === 1 ? 'hole' : 'holes'}
          {round.finishedAt === null && ' · not finished'}
        </small>
        <RoundStrip round={round} />
      </span>
      <span className="big">
        {sum.holesScored ? sum.strokes : '–'}
        {sum.holesScored > 0 && <small>{toPar(sum.toPar)}</small>}
      </span>
    </button>
  );
}
