import type { Round } from '../types';
import { scoreOf } from './round';

const KIND = (over: number) => (over < 0 ? 'under' : over === 0 ? 'level' : over === 1 ? 'one' : 'more');

/** The shape of a round: a bar for each hole, taller the further over par it was. */
export function RoundStrip({ round }: { round: Round }) {
  const holes = [...round.holes].sort((a, b) => a.number - b.number);
  return (
    <span className="strip" aria-hidden>
      {holes.map((hole) => {
        const { strokes } = scoreOf(round, hole.number);
        return <i key={hole.number} className={strokes === null ? '' : KIND(strokes - hole.par)} />;
      })}
    </span>
  );
}
