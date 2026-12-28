import { useState } from 'react';
import { currentGps, useGps } from '../gps/gps';
import type { GpsFix, LatLon } from '../types';
import { Sheet } from '../ui/Sheet';
import { distanceYards, YARDS_PER_METRE } from './geo';
import { markGreen } from './saved';

/** Standing further than this from where the map ends the hole is worth a second look. */
const FAR_FROM_END_YD = 60;
/** Moving a mark further than this is more likely a slip than a better reading. */
const BIG_MOVE_YD = 30;

interface Props {
  courseId: string;
  courseName: string;
  hole: number;
  mark: GpsFix | null;
  /** Where the map says the hole finishes, if it's mapped. */
  end: LatLon | null;
}

/** Lets him record the middle of a green that isn't on the map, by standing on it. */
export function GreenMark(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn hm-mark" onClick={() => setOpen(true)}>
        {props.mark ? 'Change green mark' : 'On the green? Mark its middle'}
      </button>
      {open && <MarkSheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function MarkSheet({ courseId, courseName, hole, mark, end, onClose }: Props & { onClose: () => void }) {
  const gps = useGps();
  const [moving, setMoving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const good = gps.status === 'ok' ? gps.fix : null;
  const within = (fix: GpsFix) => `${Math.max(1, Math.round(fix.accuracyM * YARDS_PER_METRE))} yd`;
  const fromEnd = good && end ? Math.round(distanceYards(good, end)) : 0;
  const save = (spot: GpsFix | null) => {
    markGreen(courseId, courseName, hole, spot);
    onClose();
  };
  return (
    <Sheet title={`Hole ${hole} green`} onClose={onClose}>
      <p>
        {mark
          ? `You marked this green, and GPS was good to within ${within(mark)}.${good ? ` The mark is ${Math.round(distanceYards(good, mark))} yd from you.` : ''}`
          : 'Stand in the middle of the green, then tap the button. From then on the app measures to that spot.'}
      </p>
      {fromEnd > FAR_FROM_END_YD && (
        <p className="notice">The map shows this hole finishing {fromEnd} yd from you. Mark it only if you're on the green.</p>
      )}
      {moving && good && mark && (
        <p className="notice">That moves the mark {Math.round(distanceYards(good, mark))} yd. Do it only if you're on the green.</p>
      )}
      <p className="muted" role="status">
        {good ? `GPS is good to within ${within(good)}.` : 'Waiting for a good GPS reading…'}
      </p>
      <button
        className="btn primary"
        disabled={!good}
        onClick={() => {
          // What the screen last drew may be a few seconds old.
          const now = currentGps();
          if (now.status !== 'ok') return;
          if (mark && !moving && distanceYards(now.fix!, mark) > BIG_MOVE_YD) setMoving(true);
          else save(now.fix);
        }}
      >
        {moving ? "I'm on the green. Move the mark" : mark ? 'Move the mark to where I am' : 'Mark the middle here'}
      </button>
      {mark && (
        <button className="btn quiet danger" onClick={() => (removing ? save(null) : setRemoving(true))}>
          {removing ? 'Tap again to remove it' : 'Remove the mark'}
        </button>
      )}
    </Sheet>
  );
}
