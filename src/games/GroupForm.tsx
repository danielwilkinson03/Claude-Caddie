import { useState } from 'react';
import { newId } from '../storage/store';
import type { GameKind, Group, Player } from '../types';
import { MOST_FRIENDS, readStrokes } from './games';
import './games.css';

const GAMES: { kind: GameKind; name: string; about: string }[] = [
  { kind: 'skins', name: 'Skins', about: 'The lowest score on a hole wins a skin. A tie carries it to the next hole.' },
  { kind: 'match', name: 'Match play', about: 'You against each friend, by holes won.' },
  { kind: 'nassau', name: 'Nassau', about: 'Three matches against each friend: front 9, back 9 and all 18.' },
];

/** Who is playing and which side games. Saves nothing itself. */
export function GroupForm({ group, onChange }: { group: Group; onChange: (group: Group) => void }) {
  const { players, games } = group;
  const change = (id: string, to: Partial<Player>) =>
    onChange({ ...group, players: players.map((p) => (p.id === id ? { ...p, ...to } : p)) });
  const strokes = (label: string, value: number, onStrokes: (n: number) => void) =>
    games.length > 0 && <StrokesInput label={label} value={value} onStrokes={onStrokes} />;
  return (
    <>
      <div className="row" role="group" aria-label="Side games">
        {GAMES.map(({ kind, name }) => (
          <button
            key={kind}
            className={`btn game ${games.includes(kind) ? 'on' : ''}`}
            aria-pressed={games.includes(kind)}
            onClick={() => onChange({ ...group, games: games.includes(kind) ? games.filter((g) => g !== kind) : [...games, kind] })}
          >
            {name}
          </button>
        ))}
      </div>
      {GAMES.filter(({ kind }) => games.includes(kind)).map(({ kind, name, about }) => (
        <p key={kind} className="muted">
          <b>{name}:</b> {about}
        </p>
      ))}
      <div className="group">
        {games.length > 0 && (
          <div className="row">
            <b className="grow">You</b>
            <span className="muted">Strokes</span>
            {strokes('Your strokes', group.myStrokesGiven, (myStrokesGiven) => onChange({ ...group, myStrokesGiven }))}
            <span className="remove" />
          </div>
        )}
        {players.map((p, i) => (
          <div key={p.id} className="row">
            <input
              className="grow"
              aria-label={`Friend ${i + 1} name`}
              placeholder={`Friend ${i + 1}`}
              maxLength={20}
              value={p.name}
              onChange={(e) => change(p.id, { name: e.target.value })}
            />
            {strokes(`Friend ${i + 1} strokes`, p.strokesGiven, (strokesGiven) => change(p.id, { strokesGiven }))}
            <button
              className="btn quiet remove"
              aria-label={`Remove ${p.name.trim() || `friend ${i + 1}`}`}
              onClick={() => onChange({ ...group, players: players.filter((o) => o !== p) })}
            >
              ✕
            </button>
          </div>
        ))}
        {players.length < MOST_FRIENDS && (
          <button className="btn" onClick={() => onChange({ ...group, players: [...players, { id: newId(), name: '', strokesGiven: 0 }] })}>
            Add a friend
          </button>
        )}
      </div>
      {games.length > 0 && (
        <p className="muted">
          Strokes are for the holes you're playing today. Leave them empty to play even. The lowest plays at zero, and the rest get the
          difference on the hardest holes.
        </p>
      )}
      <p className="muted">Names and scores stay on your phone and in your backups. Claude never sees them.</p>
    </>
  );
}

/** Keeps what he types as it is, then shows the whole strokes it came to once he moves on. */
function StrokesInput({ label, value, onStrokes }: { label: string; value: number; onStrokes: (n: number) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      className="strokes"
      inputMode="decimal"
      maxLength={5}
      aria-label={label}
      placeholder="0"
      value={typing ?? (value || '')}
      onChange={(e) => {
        setTyping(e.target.value);
        onStrokes(readStrokes(e.target.value));
      }}
      onBlur={() => setTyping(null)}
    />
  );
}
