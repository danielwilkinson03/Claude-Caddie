import type { LatLon } from '../types';
import { Sheet } from '../ui/Sheet';
import { useHeading } from './compass';
import { distanceYards } from './geo';
import { bearingTo, turnTo } from './tools';

/** Closer than this, or than three times what GPS could be off by, that error alone could turn the arrow a long way. */
const TOO_CLOSE_YD = 30;
/** Within this of straight ahead is as good as a phone's compass gets. */
const AHEAD_DEG = 10;

interface Props {
  me: LatLon | null;
  target: LatLon;
  toFlag: boolean;
  roughYards: number | null;
  onClose: () => void;
}

/** An arrow that turns toward a green he can't see. */
export function FindGreen({ me, target, toFlag, roughYards, onClose }: Props) {
  // Any place on the course will do for the difference between true and magnetic north.
  const heading = useHeading(target);
  const yards = me && Math.round(distanceYards(me, target));
  const close = yards !== null && yards < Math.max(TOO_CLOSE_YD, 3 * (roughYards ?? 0));
  const turn = me && !close && heading && heading !== 'none' ? turnTo(bearingTo(me, target), heading.deg) : null;
  const unsure = turn !== null && heading !== 'none' && !!heading?.unsure;
  const ahead = turn !== null && !unsure && Math.abs(turn) <= AHEAD_DEG;

  const say = !me
    ? "GPS isn't good enough to point from here, or you're not near this hole."
    : close
      ? roughYards === null
        ? "You're too close for an arrow to help."
        : `GPS could be ${roughYards} yd off, which is too much to point from this close.`
      : heading === 'none'
        ? "This phone's compass isn't working."
        : heading === null
          ? 'Reading the compass…'
          : unsure
            ? 'The compass is unsure. Step away from the cart and move the phone in a figure of eight.'
            : ahead
              ? 'Straight ahead'
              : `Turn ${turn! < 0 ? 'left' : 'right'}`;

  return (
    <Sheet title={toFlag ? 'To your flag spot' : 'To the middle of the green'} onClose={onClose}>
      {turn !== null && (
        <svg className={`fg-arrow ${ahead ? 'ahead' : ''} ${unsure ? 'unsure' : ''}`} viewBox="-100 -100 200 200" role="img" aria-label="Arrow toward the green">
          <circle r={96} />
          <path d="M0-80 52 12H20V72H-20V12H-52Z" transform={`rotate(${turn.toFixed(1)})`} />
        </svg>
      )}
      <p className={`fg-say ${turn === null || unsure ? 'notice' : ''}`} role="status">
        {say}
      </p>
      {yards !== null && (
        <p className="fg-yards">
          <b className="big">{yards}</b> yd{roughYards !== null && `, ±${roughYards} yd`}
        </p>
      )}
      <p className="muted">A rough direction, not an aiming line. Hold the phone out in front of you, away from the cart and your clubs.</p>
    </Sheet>
  );
}
