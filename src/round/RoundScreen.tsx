import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { useMemo, useState } from 'react';
import { bagOf, describeSource, lengthsByClub, suggestClub } from '../clubs/clubs';
import { ConditionsLine, usePlaysLike } from '../conditions';
import { HoleMap } from '../course';
import { currentGps, isAccurate, retryGps, useGps, WAIT_MS, waitForFix, type GpsState } from '../gps/gps';
import { newId, store, useDoc, useList } from '../storage/store';
import type { HoleScore, Round } from '../types';
import { useBack } from '../ui/back';
import { Sheet } from '../ui/Sheet';
import {
  addShot, changeShot, measure, neighbour, placeShot, removeShot, scoreOf, setPar, setScore, shotsOn, toPar, totals,
} from './round';
import { Scorecard } from './Scorecard';
import { ClubGrid, describeLength, ShotList } from './ShotList';

type Panel = null | 'score' | 'card' | 'shots' | { club: string };

interface Props {
  roundId: string;
  onExit: () => void;
  onAskClaude: (hole: number) => void;
}

export function RoundScreen(props: Props) {
  const round = useDoc('rounds', props.roundId);
  return round ? <ActiveRound {...props} round={round} /> : null;
}

function ActiveRound({ round, onExit, onAskClaude }: Props & { round: Round }) {
  const gps = useGps();
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const [panel, setPanel] = useState<Panel>(null);
  const [target, setTarget] = useState<{ hole: number; yards: number | null }>({ hole: 0, yards: null });
  useBack(onExit);

  const number = round.currentHole;
  const hole = round.holes.find((h) => h.number === number)!;
  const score = scoreOf(round, number);
  const shots = shotsOn(round, number);
  const last = shots.at(-1);
  const sum = totals(round);
  const bag = bagOf(clubs);
  const lengths = useMemo(() => lengthsByClub(rounds), [rounds]);
  const toGreen = target.hole === number ? target.yards : null;
  const playsLike = usePlaysLike(round, number, toGreen);
  const suggested = toGreen === null ? null : suggestClub(playsLike?.yards ?? toGreen, clubs, lengths);

  // Always change the latest saved round: a GPS reading can arrive after other taps.
  const update = (change: (latest: Round) => Round) => {
    const latest = store.get('rounds', round.id);
    if (latest) void store.put('rounds', round.id, change(latest));
  };
  const goTo = (to: number | null) => {
    if (to !== null) update((r) => ({ ...r, currentHole: to }));
    setPanel(null);
  };
  const finish = () => {
    update((r) => ({ ...r, finishedAt: Date.now() }));
    onExit();
  };

  const markShot = () => {
    void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined);
    const id = newId();
    const now = currentGps();
    const good = now.status === 'ok' ? now.fix : null;
    // Saved before anything else. If GPS is still warming up, the position is filled in when it settles.
    update((r) => addShot(r, id, number, good, Date.now()));
    if (!good) void waitForFix().then((fix) => fix && update((r) => placeShot(r, id, fix)));
    if (bag.length) setPanel({ club: id });
  };

  const ballIsHere = (shotId: string) => {
    const now = currentGps();
    if (now.status === 'ok') update((r) => changeShot(r, shotId, { end: now.fix, endMarked: true }));
  };

  const open = last && !last.end;
  const canMeasure = open && isAccurate(last.start);
  const describeOpen = () => {
    if (!last) return '';
    if (canMeasure) {
      const { yards } = measure(last.start, gps.fix);
      return yards === null ? 'Waiting for a good GPS reading' : `${yards} yd from you`;
    }
    const settling = !last.start && Date.now() - last.at <= WAIT_MS;
    return settling ? 'Waiting for a good GPS reading' : "GPS was too weak here, so this shot can't be measured";
  };
  const lastClub = last && clubs.find((c) => c.id === last.club)?.name;

  return (
    <main className="round">
      <header className="round-head">
        <button className="btn step" aria-label="Previous hole" disabled={neighbour(round, -1) === null} onClick={() => goTo(neighbour(round, -1))}>
          ‹
        </button>
        <div className="hole-name">
          <b>Hole {number}</b>
          <span>
            Par {hole.par}
            {hole.strokeIndex ? ` · Hcp ${hole.strokeIndex}` : ''}
          </span>
        </div>
        <button className="btn step" aria-label="Next hole" disabled={neighbour(round, 1) === null} onClick={() => goTo(neighbour(round, 1))}>
          ›
        </button>
        <button className="btn total" aria-label="Scorecard" onClick={() => setPanel('card')}>
          {sum.holesScored ? toPar(sum.toPar) : '–'}
          <small>card</small>
        </button>
      </header>

      <GpsNotice gps={gps} />

      <div className="map">
        <HoleMap
          key={number}
          courseId={round.courseId}
          hole={number}
          position={gps.fix}
          shots={shots}
          onTargetYards={(yards) => setTarget((t) => (t.hole === number && t.yards === yards ? t : { hole: number, yards }))}
        />
      </div>

      <ConditionsLine round={round} hole={number} playsLike={playsLike} />

      {suggested && (
        <p className="suggestion">
          <b>{suggested.club.name}</b> · {suggested.yards} yd, {describeSource(suggested)}
        </p>
      )}

      {last && (
        <div className="row last-shot">
          <button className="btn item grow" onClick={() => setPanel('shots')}>
            <span className="grow">
              Shot {shots.length}
              {lastClub ? ` · ${lastClub}` : ''}
              <small>
                {open ? describeOpen() : describeLength(last)}
              </small>
            </span>
          </button>
          {canMeasure && (
            <button
              className="btn"
              style={{ flex: 'none' }}
              disabled={gps.status !== 'ok'}
              onClick={() => ballIsHere(last.id)}
            >
              Ball is here
            </button>
          )}
        </div>
      )}

      <footer className="row actions">
        <button className="btn primary" onClick={markShot}>
          Mark shot
        </button>
        <button className="btn" onClick={() => setPanel('score')}>
          {score.strokes === null ? 'Score' : `Score ${score.strokes}`}
        </button>
        <button className="btn ask" onClick={() => onAskClaude(number)}>
          Ask Claude
        </button>
      </footer>

      {panel === 'score' && (
        <ScoreSheet
          key={number}
          title={`Hole ${number} score`}
          par={hole.par}
          score={score}
          tracked={shots.length}
          onScore={(change) => update((r) => setScore(r, number, change))}
          onPar={(par) => update((r) => setPar(r, number, par))}
          next={neighbour(round, 1)}
          onNext={() => (neighbour(round, 1) === null ? setPanel('card') : goTo(neighbour(round, 1)))}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'card' && (
        <Sheet title="Scorecard" onClose={() => setPanel(null)}>
          <Scorecard round={round} onHole={goTo} />
          <FinishButton missing={round.holes.length - sum.holesScored} onFinish={finish} />
          <button className="btn quiet" onClick={onExit}>
            Leave and come back later
          </button>
        </Sheet>
      )}
      {panel === 'shots' && (
        <Sheet title={`Hole ${number} shots`} onClose={() => setPanel(null)}>
          <ShotList
            round={round}
            hole={number}
            clubs={clubs}
            onClub={(shot) => bag.length && setPanel({ club: shot.id })}
            onRemove={(shot) => update((r) => removeShot(r, shot.id))}
          />
        </Sheet>
      )}
      {panel !== null && typeof panel === 'object' && (
        <Sheet title="Which club?" onClose={() => setPanel(null)}>
          <ClubGrid
            clubs={bag}
            chosen={round.shots.find((s) => s.id === panel.club)?.club ?? null}
            suggested={panel.club === last?.id ? suggested : null}
            onPick={(club) => {
              update((r) => changeShot(r, panel.club, { club: club.id }));
              setPanel(null);
            }}
          />
          <button
            className="btn quiet danger"
            onClick={() => {
              update((r) => removeShot(r, panel.club));
              setPanel(null);
            }}
          >
            Remove this shot
          </button>
        </Sheet>
      )}
    </main>
  );
}

function GpsNotice({ gps }: { gps: GpsState }) {
  if (gps.status === 'ok' || gps.status === 'off') return null;
  if (gps.status === 'denied' || gps.status === 'approximate')
    return (
      <div className="notice row">
        <span className="grow">
          {gps.status === 'denied'
            ? "Location is off, so there are no distances. Turn it on in the phone's settings."
            : 'This app only gets your rough area, so there are no distances. Allow precise location.'}
        </span>
        <button className="btn" style={{ flex: 'none' }} onClick={() => void retryGps()}>
          Try again
        </button>
      </div>
    );
  return (
    <div className="notice">
      {gps.status === 'weak'
        ? `GPS is weak (within ${Math.round(gps.fix!.accuracyM * 1.09361)} yd)`
        : gps.status === 'unavailable'
          ? "The phone can't get a GPS position. Still trying."
          : 'Finding GPS…'}
    </div>
  );
}

function ScoreSheet({
  title, par, score, tracked, next, onScore, onPar, onNext, onClose,
}: {
  title: string;
  par: number;
  score: HoleScore;
  tracked: number;
  next: number | null;
  onScore: (change: Partial<HoleScore>) => void;
  onPar: (par: number) => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const high = (score.strokes ?? 0) > 9;
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="score-grid" role="group" aria-label="Strokes">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <button
            key={n}
            className={`btn ${score.strokes === n ? 'on' : ''} ${n === par ? 'par' : ''}`}
            aria-label={`${n} strokes`}
            onClick={() => onScore({ strokes: score.strokes === n ? null : n })}
          >
            {n}
            <small>{n === par ? 'par' : toPar(n - par)}</small>
          </button>
        ))}
        <button
          className={`btn ${high ? 'on' : ''}`}
          aria-label="10 or more strokes"
          onClick={() => onScore({ strokes: high ? score.strokes! + 1 : 10 })}
        >
          {high ? score.strokes : '10+'}
          <small>{high ? 'tap to add' : ''}</small>
        </button>
      </div>
      <div className="row" role="group" aria-label="Putts">
        <span className="label">Putts</span>
        {[0, 1, 2, 3, 4].map((n) => (
          <button
            key={n}
            className={`btn ${score.putts === n ? 'on' : ''}`}
            aria-label={`${n} putts`}
            onClick={() => onScore({ putts: score.putts === n ? null : n })}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="row">
        <Stepper label="Penalties" value={score.penalties} min={0} max={9} onChange={(penalties) => onScore({ penalties })} />
        <Stepper label="Par" value={par} min={3} max={6} onChange={onPar} />
      </div>
      <p className="muted">
        Strokes include putts and penalties.{tracked > 0 && ` You marked ${tracked} ${tracked === 1 ? 'shot' : 'shots'}.`}
      </p>
      <button className="btn primary" onClick={onNext}>
        {next === null ? 'See scorecard' : `Go to hole ${next}`}
      </button>
    </Sheet>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper">
      <button className="btn" aria-label={`Lower ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span>
        <b>{value}</b>
        <small>{label}</small>
      </span>
      <button className="btn" aria-label={`Raise ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

function FinishButton({ missing, onFinish }: { missing: number; onFinish: () => void }) {
  const [asked, setAsked] = useState(false);
  if (!asked)
    return (
      <button className="btn primary" onClick={() => setAsked(true)}>
        Finish round
      </button>
    );
  return (
    <button className="btn primary" onClick={onFinish}>
      {missing ? `${missing} ${missing === 1 ? 'hole has' : 'holes have'} no score. Finish anyway` : 'Tap again to finish'}
    </button>
  );
}
