import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { useEffect, useRef, useState } from 'react';
import { AdviceNote, useClubAdvice } from '../clubs/advice';
import { bagOf, describeSource } from '../clubs/clubs';
import { ConditionsLine, usePlaysLike } from '../conditions';
import { HoleMap } from '../course';
import { AddGroup, friendsMissing } from '../games';
import { currentGps, isAccurate, retryGps, useGps, WAIT_MS, waitForFix, type GpsState } from '../gps/gps';
import { newId, store, useDoc, useList } from '../storage/store';
import { useSettings } from '../settings';
import type { Round } from '../types';
import { useBack } from '../ui/back';
import { Icon } from '../ui/icons';
import { useRemembered } from '../ui/remember';
import { Sheet } from '../ui/Sheet';
import {
  addShot, changeShot, measure, moveOn, neighbour, placeShot, removeShot, scoreOf, shotsOn, toPar, totals,
} from './round';
import { HoleNine, Scorecard } from './Scorecard';
import { ScoreFields } from './ScoreFields';
import { ClubGrid, describeLength, ShotsPanel } from './ShotList';
import { useNextHole } from './useNextHole';
import { useScreenOn } from './screenOn';
import { useVolumeButton } from './volumeButton';

type Panel = null | 'score' | 'card' | 'shots' | { club: string; byButton?: boolean } | { missed: number };

/** The last time the app changed holes for him. */
interface Moved {
  roundId: string;
  from: number;
  to: number;
  at: number;
  /** Shots from this time on moved with him. */
  teeTime: number;
  /** He has seen that friends' scores are missing. One may have picked up, so it isn't asked again. */
  askedFriends?: boolean;
}

/** He can't hit twice this quickly, so a second press of the volume button is a slip. */
const SLIP_MS = 3_000;

interface Props {
  roundId: string;
  onExit: () => void;
  onFinish: () => void;
  onAskClaude: (hole: number) => void;
}

export function RoundScreen(props: Props) {
  const round = useDoc('rounds', props.roundId);
  return round ? <ActiveRound {...props} round={round} /> : null;
}

function ActiveRound({ round, onExit, onFinish, onAskClaude }: Props & { round: Round }) {
  const gps = useGps();
  const clubs = useList('clubs');
  const [panel, setPanel] = useState<Panel>(null);
  const [target, setTarget] = useState<{ hole: number; yards: number | null }>({ hole: 0, yards: null });
  const [moved, setMoved] = useRemembered<Moved | null>('moved-hole', null);
  const markedAt = useRef(0);
  const { volumeButtonMarksShot } = useSettings();
  const arrival = useNextHole(round, gps.fix);
  useBack(onExit);
  useScreenOn();

  const number = round.currentHole;
  const hole = round.holes.find((h) => h.number === number)!;
  const score = scoreOf(round, number);
  const shots = shotsOn(round, number);
  const last = shots.at(-1);
  const sum = totals(round);
  const bag = bagOf(clubs);
  const toGreen = target.hole === number ? target.yards : null;
  const playsLike = usePlaysLike(round, number, toGreen);
  const suggested = useClubAdvice(round, number, toGreen, playsLike);

  // Always change the latest saved round: a GPS reading can arrive after other taps.
  const update = (change: (latest: Round) => Round) => {
    const latest = store.get('rounds', round.id);
    if (latest) void store.put('rounds', round.id, change(latest));
  };
  const goTo = (to: number | null) => {
    // Going on by hand answers the question about the next tee, so his tee shot comes along.
    if (to !== null && to === arrival.next && arrival.verdict !== 'stay') followHim();
    else if (to !== null && to !== number) {
      arrival.choose(to);
      update((r) => ({ ...r, currentHole: to }));
    }
    setPanel(null);
  };
  /** Follows him to the next tee, with any shot he already hit there. Gives the hole he is now on. */
  const followHim = (): number => {
    const to = arrival.next!;
    setMoved({ roundId: round.id, from: number, to, at: Date.now(), teeTime: arrival.teeTime });
    update((r) => moveOn(r, number, to, arrival.teeTime));
    return to;
  };
  const undoMove = ({ from, to, teeTime }: Moved) => {
    arrival.choose(from);
    update((r) => moveOn(r, to, from, teeTime));
    setMoved(null);
  };
  // Never change holes under an open scorecard or score, or the next tap would land on the wrong hole.
  const free = panel === null || (typeof panel === 'object' && 'club' in panel);
  useEffect(() => {
    if (arrival.verdict === 'go' && free) followHim();
  });
  const finish = () => {
    update((r) => ({ ...r, finishedAt: Date.now() }));
    onFinish();
  };

  const markShot = (byButton = false) => {
    if (byButton && Date.now() - markedAt.current < SLIP_MS) return;
    markedAt.current = Date.now();
    // The button is pressed without looking, so its buzz has to be felt through a glove.
    void (byButton ? Haptics.vibrate({ duration: 300 }) : Haptics.impact({ style: ImpactStyle.Medium })).catch(() => undefined);
    const on = arrival.verdict === 'go' ? followHim() : number;
    const id = newId();
    const now = currentGps();
    const good = now.status === 'ok' ? now.fix : null;
    // Saved before anything else. If GPS is still warming up, the position is filled in when it settles.
    update((r) => addShot(r, id, on, good, Date.now()));
    if (!good) void waitForFix().then((fix) => fix && update((r) => placeShot(r, id, fix)));
    // A press in a pocket must be easy to take back, so the button always shows what it did.
    if (bag.length || byButton) setPanel({ club: id, byButton });
  };
  useVolumeButton(volumeButtonMarksShot && free, () => markShot(true));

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
  const asking = arrival.verdict === 'ask';
  const justMoved = moved?.roundId === round.id && moved.to === number ? moved : null;
  const canUndo = justMoved && !shots.some((s) => s.at > justMoved.at);
  const noScore = !!justMoved && scoreOf(round, justMoved.from).strokes === null;
  const friends = justMoved && !justMoved.askedFriends ? friendsMissing(round, justMoved.from) : [];
  const missed = noScore || friends.length ? justMoved!.from : null;
  const clubPanel = panel !== null && typeof panel === 'object' && 'club' in panel ? panel : null;
  const clubShot = clubPanel && round.shots.find((s) => s.id === clubPanel.club);
  const closeMissed = () => {
    if (moved) setMoved({ ...moved, askedFriends: true });
    setPanel(null);
  };
  const missedHole = panel !== null && typeof panel === 'object' && 'missed' in panel ? round.holes.find((h) => h.number === panel.missed) : null;
  const lastClub = last && clubs.find((c) => c.id === last.club)?.name;

  return (
    <main className="round live">
      <div className="field">
        <header className="round-head">
          <div className="hole-nav">
            <button className="btn step" aria-label="Previous hole" disabled={neighbour(round, -1) === null} onClick={() => goTo(neighbour(round, -1))}>
              <Icon name="back" />
            </button>
            <div className="hole-name">
              <b>Hole {number}</b>
              <span>
                Par {hole.par}
                {hole.strokeIndex ? ` · Hcp ${hole.strokeIndex}` : ''}
              </span>
            </div>
            <button className="btn step" aria-label="Next hole" disabled={neighbour(round, 1) === null} onClick={() => goTo(neighbour(round, 1))}>
              <Icon name="next" />
            </button>
          </div>
          <button className="btn total" aria-label="Scorecard" onClick={() => setPanel('card')}>
            {sum.holesScored ? toPar(sum.toPar) : '–'}
            <small>card</small>
          </button>
        </header>

        <GpsNotice gps={gps} />

        <div className="map">
          <HoleMap
            key={number}
            roundId={round.id}
            courseId={round.courseId}
            hole={number}
            position={gps.fix}
            shots={shots}
            onTargetYards={(yards) => setTarget((t) => (t.hole === number && t.yards === yards ? t : { hole: number, yards }))}
          />
        </div>
      </div>

      <section className="dock">
        {suggested && (
          <p className="suggestion">
            <b>{suggested.club.name}</b>
            <span>
              {suggested.yards} yd, {describeSource(suggested)}
            </span>
            <AdviceNote advice={suggested} />
          </p>
        )}

        <ConditionsLine round={round} hole={number} playsLike={playsLike} />

        {asking ? (
          <div className="next-hole" role="status">
            <b>Are you on hole {arrival.next} now?</b>
            <div className="row">
              <button className="btn" onClick={followHim}>
                Go to hole {arrival.next}
              </button>
              <button className="btn" onClick={() => arrival.choose(number)}>
                Not yet
              </button>
            </div>
          </div>
        ) : (
          (canUndo || missed !== null) && (
            <div className={`next-hole ${canUndo && missed !== null ? '' : 'one'}`} role="status">
              <b>
                {canUndo && `Moved to hole ${number}. `}
                {missed !== null &&
                  (noScore ? `Hole ${missed} has no score.` : `Hole ${missed} has no score for ${friends.length === 1 ? friends[0]!.name : 'some friends'}.`)}
              </b>
              <div className="row">
                {missed !== null && (
                  <button className="btn" onClick={() => setPanel({ missed })}>
                    Add score
                  </button>
                )}
                {canUndo && (
                  <button className="btn" onClick={() => undoMove(justMoved)}>
                    Back to hole {justMoved.from}
                  </button>
                )}
              </div>
            </div>
          )
        )}

        {last && !asking && (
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
          <button className="btn primary" onClick={() => markShot()}>
            <Icon name="mark" />
            Mark shot
          </button>
          <button className="btn" onClick={() => setPanel('score')}>
            <Icon name="score" />
            {score.strokes === null ? 'Score' : `Score ${score.strokes}`}
          </button>
          <button className="btn" aria-label="Ask Claude" onClick={() => onAskClaude(number)}>
            <Icon name="ask" />
            Claude
          </button>
        </footer>
      </section>

      {panel === 'score' && (
        <Sheet title={`Hole ${number} score`} onClose={() => setPanel(null)}>
          <HoleNine round={round} />
          <ScoreFields round={round} hole={hole} update={update} />
          <button
            className="btn primary"
            onClick={() => (neighbour(round, 1) === null ? setPanel('card') : goTo(neighbour(round, 1)))}
          >
            {neighbour(round, 1) === null ? 'See scorecard' : `Go to hole ${neighbour(round, 1)}`}
          </button>
        </Sheet>
      )}
      {missedHole && (
        <Sheet title={`Hole ${missedHole.number} score`} onClose={closeMissed}>
          <ScoreFields round={round} hole={missedHole} update={update} />
          <button className="btn primary" onClick={closeMissed}>
            Back to hole {number}
          </button>
        </Sheet>
      )}
      {panel === 'card' && (
        <Sheet title="Scorecard" onClose={() => setPanel(null)}>
          <Scorecard round={round} onHole={goTo} />
          {!sum.holesScored && <AddGroup round={round} />}
          <FinishButton missing={round.holes.length - sum.holesScored} onFinish={finish} />
          <button className="btn quiet" onClick={onExit}>
            Main menu, keep this round going
          </button>
        </Sheet>
      )}
      {panel === 'shots' && (
        <Sheet title={`Hole ${number} shots`} onClose={() => setPanel(null)}>
          <ShotsPanel round={round} hole={number} clubs={clubs} update={update} />
        </Sheet>
      )}
      {clubPanel && clubShot && (
        <Sheet
          title={clubPanel.byButton ? `Shot ${shotsOn(round, clubShot.hole).indexOf(clubShot) + 1} marked` : 'Which club?'}
          onClose={() => setPanel(null)}
        >
          <ClubGrid
            clubs={bag}
            chosen={clubShot.club}
            suggested={clubShot === last ? suggested : null}
            onPick={(club) => {
              update((r) => changeShot(r, clubShot.id, { club: club.id }));
              setPanel(null);
            }}
          />
          <button
            className="btn quiet danger"
            onClick={() => {
              update((r) => removeShot(r, clubShot.id));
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

function FinishButton({ missing, onFinish }: { missing: number; onFinish: () => void }) {
  const [asked, setAsked] = useState(false);
  if (!asked)
    return (
      <button className={`btn ${missing ? '' : 'primary'}`} onClick={() => setAsked(true)}>
        Finish round
      </button>
    );
  return (
    <button className="btn primary" onClick={onFinish}>
      {missing ? `${missing} ${missing === 1 ? 'hole has' : 'holes have'} no score. Finish anyway` : 'Tap again to finish'}
    </button>
  );
}
