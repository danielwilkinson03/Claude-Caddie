import { useState } from 'react';
import { bagOf, isPutter, type ClubDistance } from '../clubs/clubs';
import { newId } from '../storage/store';
import type { Club, Round, Shot } from '../types';
import { changeShot, insertShot, removeShot, shotLength, shotsOn } from './round';

const WHY = {
  open: 'No end marked',
  'no-gps': 'No GPS, so no distance',
  'weak-gps': 'GPS too weak to measure',
  tapped: 'Shown on the map, so not measured',
};

export function describeLength(shot: Shot): string {
  const length = shotLength(shot);
  return length.yards === null ? WHY[length.why] : `${length.yards} yd`;
}

/** The shots on a hole, each of which can be changed, removed, or have a forgotten shot added before it. */
export function ShotsPanel({
  round, hole, clubs, update, first = null, onShow,
}: {
  round: Round;
  hole: number;
  clubs: Club[];
  update: (change: (latest: Round) => Round) => void;
  /** The shot to open with. */
  first?: string | null;
  /** Lets him show on the map where a shot without a GPS position was hit from. */
  onShow?: (shot: Shot) => void;
}) {
  const [editing, setEditing] = useState(first);
  const [removing, setRemoving] = useState(false);
  const shots = shotsOn(round, hole);
  const index = shots.findIndex((s) => s.id === editing);
  const shot = shots[index];
  const open = (id: string | null) => {
    setEditing(id);
    setRemoving(false);
  };
  const add = (beforeId: string | null) => {
    const id = newId();
    update((r) => insertShot(r, id, hole, beforeId, Date.now()));
    open(id);
  };

  if (!shot)
    return (
      <>
        {!shots.length && <p className="muted">No shots marked on this hole.</p>}
        <ol className="list">
          {shots.map((s, i) => (
            <li key={s.id}>
              <button className="btn item" onClick={() => open(s.id)}>
                <span className="grow">
                  {i + 1}. {clubs.find((c) => c.id === s.club)?.name ?? 'Choose club'}
                  <small>
                    {describeLength(s)}
                    {s.mishit && ' · mishit'}
                  </small>
                </span>
                <span aria-hidden>›</span>
              </button>
            </li>
          ))}
        </ol>
        <button className="btn" onClick={() => add(null)}>
          Add a shot I forgot
        </button>
      </>
    );

  return (
    <>
      <p>
        <b>Shot {index + 1}</b> · {describeLength(shot)}
      </p>
      <ClubGrid
        clubs={bagOf(clubs)}
        chosen={shot.club}
        suggested={null}
        onPick={(club) => update((r) => changeShot(r, shot.id, { club: club.id }))}
      />
      <button
        className={`btn ${shot.mishit ? 'on' : ''}`}
        aria-pressed={!!shot.mishit}
        onClick={() => update((r) => changeShot(r, shot.id, { mishit: !shot.mishit }))}
      >
        {shot.mishit ? 'Mishit ✓' : 'Mishit'}
        <small>Leaves it out of your club distances</small>
      </button>
      {onShow && (!shot.start || shot.start.tapped) && (
        <button className="btn" onClick={() => onShow(shot)}>
          {shot.start ? 'Move it on the map' : 'Show where you hit it from'}
        </button>
      )}
      <button className="btn" onClick={() => add(shot.id)}>
        Add a forgotten shot before this one
      </button>
      <div className="row">
        <button
          className="btn danger"
          onClick={() => {
            if (!removing) return setRemoving(true);
            update((r) => removeShot(r, shot.id));
            open(null);
          }}
        >
          {removing ? 'Tap again to delete' : 'Delete shot'}
        </button>
        <button className="btn primary" onClick={() => open(null)}>
          Done
        </button>
      </div>
    </>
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
