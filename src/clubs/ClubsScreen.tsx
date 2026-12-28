import { useMemo, useState } from 'react';
import { newId, store, useList } from '../storage/store';
import type { Club } from '../types';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { bagOf, clubDistance, describeSource, isPutter, lengthsByClub, moveClub, starterBag } from './clubs';

export function ClubsScreen({ onBack }: { onBack: () => void }) {
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const lengths = useMemo(() => lengthsByClub(rounds), [rounds]);
  const [editing, setEditing] = useState<Club | null>(null);
  const bag = bagOf(clubs);
  const retired = clubs.filter((c) => c.retired);

  const add = () =>
    setEditing({ id: newId(), name: '', carryYards: null, order: Math.max(-1, ...clubs.map((c) => c.order)) + 1 });

  return (
    <Screen title="Clubs" onBack={onBack}>
      {bag.length === 0 && (
        <>
          <p>Add your clubs to log which one you hit. You can start from a common set and change it.</p>
          <button
            className="btn primary"
            onClick={() =>
              void store.putAll(starterBag(newId).map((c) => ({ collection: 'clubs', id: c.id, value: c })))
            }
          >
            Start with a common set
          </button>
        </>
      )}
      <ul className="list">
        {bag.map((club) => {
          const known = clubDistance(club, lengths);
          return (
            <li key={club.id}>
              <button className="btn item" onClick={() => setEditing(club)}>
                <span className="grow">
                  {club.name}
                  <small className="muted">
                    {isPutter(club) ? '' : known ? describeSource(known) : 'tap to add a distance'}
                  </small>
                </span>
                {known && !isPutter(club) && <span className="big">{known.yards} yd</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <button className="btn" onClick={add}>
        Add a club
      </button>
      {retired.length > 0 && (
        <>
          <h2>Out of the bag</h2>
          <ul className="list">
            {retired.map((club) => (
              <li key={club.id} className="row">
                <span className="grow">{club.name}</span>
                <button
                  className="btn"
                  style={{ flex: 'none' }}
                  onClick={() => void store.put('clubs', club.id, { ...club, retired: false })}
                >
                  Put back
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {editing && <ClubEditor club={editing} isNew={!store.get('clubs', editing.id)} onClose={() => setEditing(null)} />}
    </Screen>
  );
}

function ClubEditor({ club, isNew, onClose }: { club: Club; isNew: boolean; onClose: () => void }) {
  const clubs = useList('clubs');
  const [name, setName] = useState(club.name);
  const [yards, setYards] = useState(club.carryYards?.toString() ?? '');
  const typed = yards.trim() === '' ? null : Number(yards);
  const valid = name.trim() !== '' && (typed === null || (Number.isInteger(typed) && typed > 0 && typed <= 450));

  const move = (by: -1 | 1) =>
    void store.putAll(moveClub(clubs, club.id, by).map((c) => ({ collection: 'clubs', id: c.id, value: c })));
  const place = bagOf(clubs).findIndex((c) => c.id === club.id);

  const save = (change: Partial<Club> = {}) => {
    void store.put('clubs', club.id, { ...(store.get('clubs', club.id) ?? club), name: name.trim(), carryYards: typed, ...change });
    onClose();
  };

  return (
    <Sheet title={isNew ? 'Add a club' : 'Edit club'} onClose={onClose}>
      <label>
        Name
        <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Your usual distance, in yards
        <input
          inputMode="numeric"
          placeholder="Leave empty if you're not sure"
          value={yards}
          onChange={(e) => setYards(e.target.value)}
        />
      </label>
      <p className="muted">After 5 measured shots, your tracked distance is used instead.</p>
      {!isNew && (
        <div className="row">
          <span className="grow">
            Place in the bag: <b>{place + 1}</b>
          </span>
          <button className="btn" style={{ flex: 'none' }} disabled={place <= 0} onClick={() => move(-1)}>
            Up
          </button>
          <button className="btn" style={{ flex: 'none' }} disabled={place >= bagOf(clubs).length - 1} onClick={() => move(1)}>
            Down
          </button>
        </div>
      )}
      <button className="btn primary" disabled={!valid} onClick={() => save()}>
        Save
      </button>
      {!isNew && (
        <button className="btn danger" disabled={!valid} onClick={() => save({ retired: true })}>
          Take out of the bag
        </button>
      )}
    </Sheet>
  );
}
