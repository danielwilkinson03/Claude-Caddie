import type { Round } from '../types';
import { scoreOf, toPar, totals } from './round';

/** The marks used on paper cards: circles under par, squares over it, doubled from two away. */
const markOf = (over: number) =>
  over <= -2 ? 'eagle' : over === -1 ? 'birdie' : over === 0 ? '' : over === 1 ? 'bogey' : 'double';

export function Scorecard({ round, onHole }: { round: Round; onHole?: (hole: number) => void }) {
  const sum = totals(round);
  const putts =
    sum.puttHoles === 0 ? '' : sum.puttHoles === sum.holesScored ? `${sum.putts} putts, ` : `${sum.putts} putts on ${sum.puttHoles}, `;
  // A round can start on any hole, but a card always reads from the lowest number.
  const holes = [...round.holes].sort((a, b) => a.number - b.number);
  const half = (from: number) => totals({ ...round, holes: holes.slice(from, from + 9) });
  const halves = holes.length === 18 ? [half(0), half(9)] : [];
  return (
    <>
      <div className="card-total">
        <span className="big">{sum.holesScored ? toPar(sum.toPar) : '–'}</span>
        <span>
          {sum.strokes} strokes, {putts}
          {sum.holesScored} of {round.holes.length} holes scored
        </span>
      </div>
      <div className="card-grid">
        {holes.map((hole) => {
          const { strokes } = scoreOf(round, hole.number);
          return (
            <button
              key={hole.number}
              className={`card-hole ${round.finishedAt === null && hole.number === round.currentHole ? 'now' : ''}`}
              disabled={!onHole}
              onClick={() => onHole?.(hole.number)}
            >
              <small aria-label={`Hole ${hole.number}, par ${hole.par}`}>
                <span>{hole.number}</span>
                <span className="muted">p{hole.par}</span>
              </small>
              <b className={strokes === null ? 'none' : markOf(strokes - hole.par)}>{strokes ?? '–'}</b>
            </button>
          );
        })}
      </div>
      {halves.length > 0 && sum.holesScored > 0 && (
        <p className="card-halves">
          {halves.map((h, i) => (
            <span key={i}>
              {i ? 'Back 9' : 'Front 9'} <b>{h.holesScored ? `${h.strokes} (${toPar(h.toPar)})` : '–'}</b>
            </span>
          ))}
        </p>
      )}
    </>
  );
}
