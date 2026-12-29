import { GroupResults } from '../games';
import { cardOf, totalText } from '../games/games';
import type { HoleInfo, Player, Round } from '../types';
import { scoreOf, toPar, totals } from './round';

/** The marks used on paper cards: circles under par, squares over it, doubled from two away. */
const markOf = (over: number) =>
  over <= -2 ? 'eagle' : over === -1 ? 'birdie' : over === 0 ? '' : over === 1 ? 'bogey' : 'double';

/** A card always reads from the lowest number, though a round can start on any hole. */
const nines = (round: Round): HoleInfo[][] => {
  const holes = [...round.holes].sort((a, b) => a.number - b.number);
  return holes.length > 9 ? [holes.slice(0, 9), holes.slice(9)] : [holes];
};

export function Scorecard({ round, onHole }: { round: Round; onHole: (hole: number) => void }) {
  const sum = totals(round);
  const putts =
    sum.puttHoles === 0 ? '' : sum.puttHoles === sum.holesScored ? `${sum.putts} putts, ` : `${sum.putts} putts on ${sum.puttHoles}, `;
  return (
    <>
      <div className="card-total">
        <span className="big">{sum.holesScored ? toPar(sum.toPar) : '–'}</span>
        <span>
          {sum.strokes} strokes, {putts}
          {sum.holesScored} of {round.holes.length} holes scored
        </span>
      </div>
      <PaperCard round={round} onHole={onHole} friends={round.group?.players} />
      <GroupResults round={round} />
    </>
  );
}

/**
 * Laid out like a paper card: hole, par and score, nine holes to a row. Holes can be tapped when there is an `onHole`,
 * and `friends` get a row each.
 */
export function PaperCard({ round, onHole, friends = [] }: { round: Round; onHole?: (hole: number) => void; friends?: Player[] }) {
  const rows = nines(round);
  return (
    <span className={`paper ${onHole ? 'taps' : ''}`}>
      {rows.map((holes, i) => {
        const sum = totals({ ...round, holes });
        return (
          <span key={i} className="nine-block">
            {round.holes.length === 18 && (
              <span className="nine-head">
                {i ? 'Back 9' : 'Front 9'}
                {sum.holesScored > 0 && (
                  <b>
                    {sum.strokes} ({toPar(sum.toPar)})
                  </b>
                )}
              </span>
            )}
            <Nine round={round} holes={holes} onHole={onHole} />
            {friends.map((friend) => (
              <FriendNine key={friend.id} name={friend.name} card={{ ...cardOf(round, friend.id), holes }} />
            ))}
          </span>
        );
      })}
    </span>
  );
}

/** The nine that the current hole is on, to check while entering its score. */
export function HoleNine({ round }: { round: Round }) {
  return <Nine round={round} holes={nines(round).find((n) => n.some((h) => h.number === round.currentHole))!} />;
}

function Nine({ round, holes, onHole }: { round: Round; holes: HoleInfo[]; onHole?: (hole: number) => void }) {
  return (
    <span className="nine">
      {holes.map((hole) => {
        const { strokes } = scoreOf(round, hole.number);
        const className = `nine-hole ${round.finishedAt === null && hole.number === round.currentHole ? 'now' : ''}`;
        const inside = (
          <>
            <i>{hole.number}</i>
            <span>{hole.par}</span>
            <b className={strokes === null ? '' : markOf(strokes - hole.par)}>{strokes}</b>
          </>
        );
        return onHole ? (
          <button
            key={hole.number}
            className={className}
            aria-label={`Hole ${hole.number}, par ${hole.par}, ${strokes === null ? 'no score' : `score ${strokes}`}`}
            onClick={() => onHole(hole.number)}
          >
            {inside}
          </button>
        ) : (
          <span key={hole.number} className={className}>
            {inside}
          </span>
        );
      })}
    </span>
  );
}

/** A friend's scores, lined up under the holes above. */
function FriendNine({ name, card }: { name: string; card: Round }) {
  return (
    <>
      <span className="nine-head friend">
        <span>{name}</span>
        <b>{totalText(card)}</b>
      </span>
      <span className="nine friend">
        {card.holes.map((hole) => {
          const { strokes } = scoreOf(card, hole.number);
          return (
            <span key={hole.number} className="nine-hole">
              <b className={strokes === null ? '' : markOf(strokes - hole.par)}>{strokes}</b>
            </span>
          );
        })}
      </span>
    </>
  );
}
