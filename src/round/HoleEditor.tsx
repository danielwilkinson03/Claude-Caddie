import { useState } from 'react';
import { HoleMap } from '../course';
import { markOf, useNotes } from '../course/notes';
import { useCourse } from '../course/saved';
import { newId, store, useList } from '../storage/store';
import type { LatLon, Round, Shot } from '../types';
import { Screen } from '../ui/Screen';
import { holesMissingShots, insertShotAt, missingShots, shotsOn, showShot } from './round';
import { ScoreFields } from './ScoreFields';
import { ShotsPanel } from './ShotList';
import { ShotMap } from './ShotMap';

/** One hole of a finished round: where the shots went, and a way to fix anything entered wrong. */
export function HoleEditor({
  round, hole: number, onHole, onBack,
}: {
  round: Round;
  hole: number;
  onHole: (hole: number) => void;
  onBack: () => void;
}) {
  const clubs = useList('clubs');
  const course = useCourse(round.courseId);
  const notes = useNotes(round.courseId);
  /** The shot he is about to show on the map, or 'new' for one that isn't in the list yet. */
  const [placing, setPlacing] = useState<Shot | 'new' | null>(null);
  /** The shot he just showed, opened so he can pick its club. */
  const [placed, setPlaced] = useState<string | null>(null);
  const drawn = course?.holes.find((h) => h.number === number);
  const line = drawn?.line;
  const order = [...round.holes].sort((a, b) => a.number - b.number);
  const index = order.findIndex((h) => h.number === number);
  const hole = order[index]!;
  const shots = shotsOn(round, number);
  const missing = missingShots(round, number) ?? 0;
  const others = holesMissingShots(round).filter((h) => h.hole !== number);
  const nextToFix = others.find((h) => h.hole > number) ?? others[0];
  const update = (change: (latest: Round) => Round) => {
    const latest = store.get('rounds', round.id);
    if (latest) void store.put('rounds', round.id, change(latest));
  };
  const step = (by: number, label: string) => (
    <button className="btn" disabled={!order[index + by]} onClick={() => onHole(order[index + by]!.number)}>
      {label}
    </button>
  );
  const show = (shot: Shot | 'new') => {
    setPlacing(shot);
    // The map is at the top of the page.
    document.querySelector('.screen')?.scrollTo(0, 0);
  };
  const cancel = () => {
    setPlaced(placing === 'new' ? null : placing!.id);
    setPlacing(null);
  };
  const place = (spot: LatLon) => {
    const id = placing === 'new' ? newId() : placing!.id;
    update((r) => (placing === 'new' ? insertShotAt(r, id, number, spot, line!, Date.now()) : showShot(r, id, spot, line!, Date.now())));
    setPlaced(id);
    setPlacing(null);
  };

  return (
    <Screen title={`Hole ${number}`} onBack={onBack}>
      {placing && (
        <div className="notice row" role="status">
          <span className="grow">
            Tap where you hit {placing === 'new' ? 'the missing shot' : `shot ${shots.findIndex((s) => s.id === placing.id) + 1}`} from
          </span>
          <button className="btn" style={{ flex: 'none' }} onClick={cancel}>
            Cancel
          </button>
        </div>
      )}
      {line && (
        <div className="review-map">
          {placing ? (
            <ShotMap
              course={course!}
              hole={drawn}
              line={line}
              mark={drawn.green ? null : markOf(notes, number)}
              shots={shots}
              onSpot={place}
              onCancel={cancel}
            />
          ) : (
            <HoleMap courseId={round.courseId} hole={number} position={null} shots={shots} />
          )}
        </div>
      )}
      <h2>Shots</h2>
      {missing > 0 && !placing && (
        <div className="notice group">
          <span>
            {missing === 1 ? '1 shot is' : `${missing} shots are`} missing. Your score has {shots.length + missing} besides putts and penalties, and
            you marked {shots.length || 'none'}.
          </span>
          {line && (
            <button className="btn" onClick={() => show('new')}>
              Show a missing shot on the map
            </button>
          )}
        </div>
      )}
      {missing < 0 && (
        <p className="notice">
          You marked {-missing} more {missing === -1 ? 'shot' : 'shots'} than your score allows. Check the score, putts and penalties, or delete a shot.
        </p>
      )}
      {!placing && (
        <ShotsPanel round={round} hole={number} clubs={clubs} update={update} first={placed} onShow={line ? show : undefined} />
      )}
      {missing <= 0 && nextToFix && (
        <button className="btn" onClick={() => onHole(nextToFix.hole)}>
          Fill in hole {nextToFix.hole} next
          <small>{nextToFix.missing} not marked</small>
        </button>
      )}
      <h2>Score</h2>
      <ScoreFields round={round} hole={hole} update={update} />
      <div className="row">
        {step(-1, '‹ Previous')}
        {step(1, 'Next ›')}
      </div>
    </Screen>
  );
}
