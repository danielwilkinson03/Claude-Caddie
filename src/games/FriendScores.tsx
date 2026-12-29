import { useState } from 'react';
import type { HoleInfo, Player, Round } from '../types';
import { ME, setFriendScore, strokesGiven, strokesOf } from './games';
import './games.css';

/** One tap for each friend's score on a hole. Shows nothing when he is playing alone. */
export function FriendScores({ round, hole, update }: {
  round: Round;
  hole: HoleInfo;
  update: (change: (latest: Round) => Round) => void;
}) {
  const { group } = round;
  if (!group?.players.length) return null;
  const given = group.games.length ? strokesGiven(round) : null;
  const mine = given?.(ME, hole.number) ?? 0;
  return (
    <section className="group friends" aria-label="Friends' scores">
      <h3 className="friends-head">
        Friends
        {mine > 0 && <small>You get {mine === 1 ? 'a stroke' : `${mine} strokes`} here</small>}
      </h3>
      {group.players.map((p) => (
        <FriendRow
          key={`${p.id} ${hole.number}`}
          friend={p}
          par={hole.par}
          strokes={strokesOf(round, p.id, hole.number)}
          gets={given?.(p.id, hole.number) ?? 0}
          onStrokes={(n) => update((r) => setFriendScore(r, p.id, hole.number, n))}
        />
      ))}
    </section>
  );
}

function FriendRow({ friend, par, strokes, gets, onStrokes }: {
  friend: Player;
  par: number;
  strokes: number | null;
  gets: number;
  onStrokes: (strokes: number | null) => void;
}) {
  const [all, setAll] = useState(false);
  const near = [par - 1, par, par + 1, par + 2];
  const other = strokes === null || near.includes(strokes) ? null : strokes;
  const high = (strokes ?? 0) > 9;
  return (
    <div className={`friend-row ${all ? 'all' : ''}`} role="group" aria-label={`${friend.name}'s score`}>
      <span className="friend-name">
        <b>{friend.name}</b>
        {gets > 0 && <small>gets {gets}</small>}
      </span>
      {(all ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : near).map((n) => (
        <button
          key={n}
          className={`btn ${strokes === n ? 'on' : ''} ${n === par ? 'par' : ''}`}
          aria-label={`${friend.name}, ${n} strokes`}
          aria-pressed={strokes === n}
          onClick={() => onStrokes(strokes === n ? null : n)}
        >
          {n}
        </button>
      ))}
      {all ? (
        <button className={`btn ${high ? 'on' : ''}`} aria-label={`${friend.name}, 10 or more strokes`} onClick={() => onStrokes(high ? strokes! + 1 : 10)}>
          {high ? strokes : '10+'}
          {high && <small>add 1</small>}
        </button>
      ) : (
        <button className={`btn ${other === null ? '' : 'on'}`} aria-label={`${friend.name}, other scores`} onClick={() => setAll(true)}>
          {other ?? '…'}
        </button>
      )}
    </div>
  );
}
