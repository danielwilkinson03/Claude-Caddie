import type { Round } from '../types';
import { scoreOf, toPar, totals } from './round';

export function Scorecard({ round, onHole }: { round: Round; onHole?: (hole: number) => void }) {
  const sum = totals(round);
  return (
    <>
      <div className="card-total">
        <span className="big">{sum.holesScored ? toPar(sum.toPar) : '–'}</span>
        <span>
          {sum.strokes} strokes, {sum.putts} putts, {sum.holesScored} of {round.holes.length} holes scored
        </span>
      </div>
      <div className="card-grid">
        {round.holes.map((hole) => {
          const { strokes } = scoreOf(round, hole.number);
          return (
            <button
              key={hole.number}
              className={`card-hole ${strokes === null ? '' : strokes < hole.par ? 'under' : strokes > hole.par ? 'over' : ''}`}
              disabled={!onHole}
              onClick={() => onHole?.(hole.number)}
            >
              <small aria-label={`Hole ${hole.number}, par ${hole.par}`}>
                <span>{hole.number}</span>
                <span className="muted">p{hole.par}</span>
              </small>
              <b>{strokes ?? '–'}</b>
            </button>
          );
        })}
      </div>
    </>
  );
}
