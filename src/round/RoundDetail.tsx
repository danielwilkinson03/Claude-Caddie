import { useState } from 'react';
import { TeeForm } from '../course';
import { AddGroup } from '../games';
import { scoringOf } from '../stats/stats';
import { store, useDoc, useList } from '../storage/store';
import type { Round } from '../types';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Tile } from '../ui/Tile';
import { Debrief } from './Debrief';
import { HoleEditor } from './HoleEditor';
import { activeRound, holesMissingShots, shotsOn } from './round';
import { dateOf } from './RoundRow';
import { Scorecard } from './Scorecard';
import { describeLength } from './ShotList';

interface Props {
  roundId: string;
  onBack: () => void;
  onAskClaude: () => void;
}

/** A finished round: how it went, its scorecard, and everything that can be fixed afterwards. */
export function RoundDetail(props: Props) {
  const round = useDoc('rounds', props.roundId);
  return round ? <Detail {...props} round={round} /> : null;
}

function Detail({ round, onBack, onAskClaude }: Props & { round: Round }) {
  const clubs = useList('clubs');
  const active = activeRound(useList('rounds'));
  const [deleting, setDeleting] = useState(false);
  const [rating, setRating] = useState(false);
  const [hole, setHole] = useState<number | null>(null);
  const missing = holesMissingShots(round);
  if (hole !== null) return <HoleEditor key={hole} round={round} hole={hole} onHole={setHole} onBack={() => setHole(null)} />;
  return (
    <Screen title={round.courseName} onBack={onBack}>
      <p className="muted">{dateOf(round)}</p>
      <section className="panel card">
        <Scorecard round={round} onHole={setHole} />
      </section>
      <p className="muted">Tap a hole to see its map or fix its score and shots.</p>
      {missing.length > 0 && (
        <button className="btn item opens" onClick={() => setHole(missing[0]!.hole)}>
          <span className="grow">
            Fill in shots you forgot
            <small>
              {missing.reduce((sum, h) => sum + h.missing, 0)} not marked, on {missing.length === 1 ? 'hole' : 'holes'}{' '}
              {missing.map((h) => h.hole).join(', ')}
            </small>
          </span>
        </button>
      )}
      {round.finishedAt !== null && <Debrief round={round} />}
      <button className="btn primary with-icon" onClick={onAskClaude}>
        <Icon name="ask" />
        Ask Claude about this round
      </button>
      <HowItWent round={round} />
      {round.shots.length > 0 && <h2>Shots</h2>}
      <ul className="list plain" hidden={!round.shots.length}>
        {round.holes.flatMap((h) => shotsOn(round, h.number)).map((shot) => (
          <li key={shot.id} className="row">
            <span className="grow">
              Hole {shot.hole} · {clubs.find((c) => c.id === shot.club)?.name ?? 'No club'}
              {shot.mishit && ' · mishit'}
            </span>
            <span>{describeLength(shot)}</span>
          </li>
        ))}
      </ul>
      <h2>Change this round</h2>
      <AddGroup round={round} />
      {(round.holes.length === 18 || round.holes.length === 9) && (
        <button className="btn item opens" aria-expanded={rating} onClick={() => setRating(!rating)}>
          <span className="grow">
            Course and slope rating
            <small>
              {round.tee ? `${round.tee.rating.toFixed(1)} / ${round.tee.slope}` : 'Not entered, so not in your handicap'}
            </small>
          </span>
        </button>
      )}
      {rating && (
        <TeeForm
          holes={round.holes.length}
          rating={round.tee ? String(round.tee.rating) : ''}
          slope={round.tee ? String(round.tee.slope) : ''}
          onSave={(tee) => {
            void store.put('rounds', round.id, { ...round, tee });
            setRating(false);
          }}
        />
      )}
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
          onBack();
          void store.delete('rounds', round.id);
        }}
      >
        {deleting ? 'Tap again to delete for good' : 'Delete round'}
      </button>
    </Screen>
  );
}

function HowItWent({ round }: { round: Round }) {
  const s = scoringOf([round]);
  if (!s.holesScored) return null;
  return (
    <div className="tiles small">
      <Tile label="Fairways" value={s.fairwaysRecorded ? `${s.fairwaysHit}/${s.fairwaysRecorded}` : null} />
      <Tile label="Greens" value={s.holesWithPuttsRecorded ? `${s.greensInRegulation}/${s.holesWithPuttsRecorded}` : null} />
      <Tile label="Putts/hole" value={s.averagePuttsPerHole?.toFixed(1)} />
      <Tile label="Penalties" value={s.penalties} />
    </div>
  );
}
