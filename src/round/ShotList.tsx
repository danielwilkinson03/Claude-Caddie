import { useState } from 'react';
import { isPutter, type ClubDistance } from '../clubs/clubs';
import type { Club, Round, Shot } from '../types';
import { shotLength, shotsOn } from './round';

const WHY = { open: 'No end marked', 'no-gps': 'No GPS, so no distance', 'weak-gps': 'GPS too weak to measure' };

export function describeLength(shot: Shot): string {
  const length = shotLength(shot);
  return length.yards === null ? WHY[length.why] : `${length.yards} yd`;
}

export function ShotList({
  round,
  hole,
  clubs,
  onClub,
  onRemove,
}: {
  round: Round;
  hole: number;
  clubs: Club[];
  onClub: (shot: Shot) => void;
  onRemove: (shot: Shot) => void;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const shots = shotsOn(round, hole);
  if (!shots.length) return <p className="muted">No shots marked on this hole.</p>;
  return (
    <ol className="list">
      {shots.map((shot, i) => (
        <li key={shot.id} className="row">
          <button className="btn item grow" onClick={() => onClub(shot)}>
            <span className="grow">
              {i + 1}. {clubs.find((c) => c.id === shot.club)?.name ?? 'Choose club'}
              <small>{describeLength(shot)}</small>
            </span>
          </button>
          <button
            className="btn danger"
            style={{ flex: 'none' }}
            onClick={() => (removing === shot.id ? onRemove(shot) : setRemoving(shot.id))}
          >
            {removing === shot.id ? 'Sure?' : 'Delete'}
          </button>
        </li>
      ))}
    </ol>
  );
}

export function ClubGrid({
  clubs,
  chosen,
  suggested,
  onPick,
}: {
  clubs: Club[];
  chosen: string | null;
  suggested: ClubDistance | null;
  onPick: (club: Club) => void;
}) {
  return (
    <div className="club-grid">
      {clubs
        .filter((c) => !isPutter(c))
        .map((club) => (
          <button
            key={club.id}
            className={`btn ${club.id === chosen ? 'on' : ''} ${club.id === suggested?.club.id ? 'suggested' : ''}`}
            onClick={() => onPick(club)}
          >
            {club.name}
            {club.id === suggested?.club.id && <small>suggested</small>}
          </button>
        ))}
    </div>
  );
}
