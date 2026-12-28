import { useState } from 'react';
import { store, useList } from '../storage/store';
import type { Round } from '../types';
import { Screen } from '../ui/Screen';
import { activeRound, toPar, totals } from './round';
import { HoleEditor } from './HoleEditor';
import { Scorecard } from './Scorecard';
import { describeLength } from './ShotList';

const dateOf = (round: Round) =>
  new Date(round.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function HistoryScreen({ onBack, onAskClaude }: { onBack: () => void; onAskClaude: (roundId: string) => void }) {
  const all = useList('rounds');
  const active = activeRound(all);
  // The round in progress is on the home screen. Any other unfinished one, such as from a backup, is listed here.
  const rounds = all.filter((r) => r !== active).sort((a, b) => b.startedAt - a.startedAt);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rounds.find((r) => r.id === openId);
  if (open) return <RoundDetail round={open} onBack={() => setOpenId(null)} onAskClaude={() => onAskClaude(open.id)} />;

  return (
    <Screen title="Rounds" onBack={onBack}>
      {rounds.length === 0 && <p>Finished rounds appear here.</p>}
      <ul className="list">
        {rounds.map((round) => {
          const sum = totals(round);
          return (
            <li key={round.id}>
              <button className="btn item" onClick={() => setOpenId(round.id)}>
                <span className="grow">
                  {round.courseName}
                  <small className="muted">
                    {dateOf(round)} · {sum.holesScored} holes{round.finishedAt === null && ' · not finished'}
                  </small>
                </span>
                <span className="big">
                  {sum.holesScored ? `${sum.strokes} (${toPar(sum.toPar)})` : '–'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}

function RoundDetail({ round, onBack, onAskClaude }: { round: Round; onBack: () => void; onAskClaude: () => void }) {
  const clubs = useList('clubs');
  const active = activeRound(useList('rounds'));
  const [deleting, setDeleting] = useState(false);
  const [hole, setHole] = useState<number | null>(null);
  if (hole !== null) return <HoleEditor key={hole} round={round} hole={hole} onHole={setHole} onBack={() => setHole(null)} />;
  return (
    <Screen title={round.courseName} onBack={onBack}>
      <p className="muted">{dateOf(round)}</p>
      <Scorecard round={round} onHole={setHole} />
      <p className="muted">Tap a hole to see its map or fix its score and shots.</p>
      <button className="btn primary" onClick={onAskClaude}>
        Ask Claude about this round
      </button>
      {round.shots.length > 0 && <h2>Shots</h2>}
      <ul className="list">
        {round.shots.map((shot) => (
          <li key={shot.id} className="row">
            <span className="grow">
              Hole {shot.hole} · {clubs.find((c) => c.id === shot.club)?.name ?? 'No club'}
              {shot.mishit && ' · mishit'}
            </span>
            <span>{describeLength(shot)}</span>
          </li>
        ))}
      </ul>
      {round.finishedAt === null && (
        <button className="btn" onClick={() => void store.put('rounds', round.id, { ...round, finishedAt: Date.now() })}>
          Mark as finished
        </button>
      )}
      {!active && (
        <button className="btn" onClick={() => void store.put('rounds', round.id, { ...round, finishedAt: null }).then(onBack)}>
          Reopen to make changes
        </button>
      )}
      <button
        className="btn danger"
        onClick={() => {
          if (!deleting) return setDeleting(true);
          void store.delete('rounds', round.id);
          onBack();
        }}
      >
        {deleting ? 'Tap again to delete for good' : 'Delete round'}
      </button>
    </Screen>
  );
}
