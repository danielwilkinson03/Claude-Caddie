import { useMemo, useState } from 'react';
import { newId, store, useList } from '../storage/store';
import type { Club } from '../types';
import { clubSpreads } from '../stats/stats';
import { Icon } from '../ui/icons';
import { TabScreen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import { Tile } from '../ui/Tile';
import { bagOf, biggestGap, clubDistance, describeSource, isPutter, lengthsByClub, moveClub, starterBag } from './clubs';
import { missPatterns } from './misses';
import type { MissPattern } from './misses';
import { MissChart } from './MissChart';

export function ClubsScreen() {
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const lengths = useMemo(() => lengthsByClub(rounds), [rounds]);
  const misses = useMemo(() => missPatterns(clubs, rounds), [clubs, rounds]);
  const [editing, setEditing] = useState<Club | null>(null);
  const bag = bagOf(clubs);
  const known = new Map(bag.filter((c) => !isPutter(c)).map((c) => [c.id, clubDistance(c, lengths)]));
  const distances = [...known.values()].filter((d) => d !== null);
  const longest = Math.max(1, ...distances.map((d) => d.yards));
  const gap = biggestGap(distances);
  const retired = clubs.filter((c) => c.retired);

  const add = () =>
    setEditing({ id: newId(), name: '', carryYards: null, order: Math.max(-1, ...clubs.map((c) => c.order)) + 1 });

  return (
    <TabScreen title="Clubs">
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
      {bag.length > 0 && (
        <div className="tiles">
          <Tile label="In the bag" value={bag.length} />
          <Tile label="Tracked" value={distances.filter((d) => d.shots !== null).length} />
          <Tile label="Biggest gap" value={gap && `${gap.yards} yd`} />
        </div>
      )}
      {bag.length > 14 && <p className="notice">The rules allow 14 clubs in a round. You have {bag.length}.</p>}
      {gap && (
        <p className="muted">
          The biggest gap is between {gap.longer.name} and {gap.shorter.name}.
        </p>
      )}
      <ul className="list rows">
        {bag.map((club) => {
          const distance = known.get(club.id);
          return (
            <li key={club.id}>
              <button className="btn item" onClick={() => setEditing(club)}>
                <span className="grow">
                  {club.name}
                  {!isPutter(club) && (
                    <small className="muted">{distance ? describeSource(distance) : 'Tap to add a distance'}{misses.get(club.id)?.usualMiss && ` · misses ${misses.get(club.id)!.usualMiss}`}</small>
                  )}
                  {distance && (
                    <span className="track">
                      <i className={distance.shots === null ? 'entered' : ''} style={{ width: `${(distance.yards / longest) * 100}%` }} />
                    </span>
                  )}
                </span>
                {distance ? <span className="big">{distance.yards} yd</span> : <Icon name="next" />}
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
      {editing && <ClubEditor club={editing} isNew={!store.get('clubs', editing.id)} misses={misses.get(editing.id)} onClose={() => setEditing(null)} />}
    </TabScreen>
  );
}

function ClubEditor({ club, isNew, misses, onClose }: { club: Club; isNew: boolean; misses: MissPattern | undefined; onClose: () => void }) {
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const spread = clubSpreads([club], rounds)[0];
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
      {spread?.enough && spread.yards && (
        <div className="tiles spread">
          <Tile label="Middle shot" value={`${spread.yards.median} yd`} />
          <Tile label="Half fall in" value={`${spread.yards.from}–${spread.yards.to}`} />
          <Tile label="Shots" value={spread.shots} />
        </div>
      )}
      {!isNew && !isPutter(club) && <MissChart pattern={misses} name={club.name} />}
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
