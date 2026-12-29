import { Tile } from '../ui/Tile';
import './clubs.css';
import { MIN_PATTERN } from './misses';
import type { MissPattern } from './misses';

const W = 340;
const H = 220;
const BALL = 5;

/** Where a club's shots finished around the spot he was most likely aiming at. */
export function MissChart({ pattern, name }: { pattern: MissPattern | undefined; name: string }) {
  const count = pattern?.shots.length ?? 0;
  if (!pattern?.enough)
    return (
      <p className="muted">
        Miss pattern: {count} of {MIN_PATTERN} shots so far. It needs tracked shots of 50 yards or more on courses you've downloaded.
      </p>
    );
  const { shots, left, onLine, right, short, pinHigh, long, middleSide, usualMiss } = pattern;
  const aimed = shots.filter((s) => s.aim !== 'line');
  const points = aimed.map((s) => ({ side: s.side, deep: s.along - s.aimYards }));
  // Without a green or a spot to finish at, only left and right mean anything.
  const flat = shots.filter((s) => s.aim === 'line').map((s) => s.side).sort((a, b) => a - b);
  const most = Math.max(20, ...shots.map((s) => Math.abs(s.side)), ...points.map((p) => Math.abs(p.deep)));
  const step = most > 60 ? 50 : most > 30 ? 25 : 10;
  const scale = (Math.min(W, H) / 2 - 24) / most;
  const x = (side: number) => W / 2 + side * scale;
  const y = (deep: number) => H / 2 - deep * scale;
  // Shots that finished on the same line are piled up, so that each one can be seen.
  const piled: { x: number; row: number }[] = [];
  for (const s of flat) {
    let row = 0;
    while (piled.some((p) => p.row === row && x(s) - p.x < 2 * BALL + 1)) row++;
    piled.push({ x: x(s), row });
  }
  const pileH = (Math.max(0, ...piled.map((p) => p.row)) + 1) * (2 * BALL + 1) + 34;
  const percent = (n: number) => `${Math.round((n / count) * 100)}%`;
  const off = Math.abs(middleSide);
  const side = middleSide < 0 ? 'left' : 'right';
  return (
    <div className="misses">
      <h3>Where it finishes</h3>
      <p>
        {usualMiss
          ? `You usually miss ${usualMiss}.${off && side === usualMiss ? ` The middle shot is ${off} yd ${side} of your aim, so try aiming about that far ${side === 'left' ? 'right' : 'left'}.` : ''}`
          : 'No clear miss to one side.'}
        {long + short >= 4 && Math.abs(long - short) >= 1.5 * Math.sqrt(long + short) && ` More finish ${short > long ? 'short' : 'long'} than ${short > long ? 'long' : 'short'}.`}
      </p>
      <div className="tiles">
        <Tile label="Left" value={percent(left)} />
        <Tile label="On line" value={percent(onLine)} />
        <Tile label="Right" value={percent(right)} />
      </div>
      {flat.length > 0 && (
        <>
          {aimed.length > 0 && <p className="muted">With the green out of reach</p>}
          <svg viewBox={`0 0 ${W} ${pileH}`} role="img" aria-label={`${name}, green out of reach: ${flat.length} shots from left to right`}>
            <rect className="zone" x={x(-step)} y={0} width={2 * step * scale} height={pileH} />
            <path className="axis" d={`M${W / 2} 0V${pileH}`} />
            {piled.map((p, i) => (
              <circle key={i} className="ball" cx={p.x} cy={pileH - 26 - p.row * (2 * BALL + 1)} r={BALL} />
            ))}
            <text x={8} y={pileH - 6}>Left</text>
            <text x={W - 8} y={pileH - 6} textAnchor="end">Right</text>
          </svg>
          {aimed.length > 0 && <p className="muted">At a green or a planned spot</p>}
        </>
      )}
      {aimed.length > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: ${short} short, ${pinHigh} pin high, ${long} long`}>
          <circle className="zone" cx={x(0)} cy={y(0)} r={step * scale} />
          <path className="axis" d={`M${W / 2} 20V${H - 20}M20 ${H / 2}H${W - 20}`} />
          {points.map((p, i) => (
            <circle key={i} className="ball" cx={x(p.side)} cy={y(p.deep)} r={BALL} />
          ))}
          <text x={W / 2 + 6} y={18}>Long</text>
          <text x={W / 2 + 6} y={H - 8}>Short</text>
          <text x={8} y={H / 2 - 8}>Left</text>
          <text x={W - 8} y={H / 2 - 8} textAnchor="end">Right</text>
        </svg>
      )}
      {aimed.length > 0 && (
        <div className="tiles">
          <Tile label="Short" value={short} />
          <Tile label="Pin high" value={pinHigh} />
          <Tile label="Long" value={long} />
        </div>
      )}
      <p className="muted">
        Your last {count} shots. The shaded part is {step} yd either side of your aim. The app can't know your aim, so it assumes your
        planned spot, the middle of the green, or the middle of the hole when the green is out of reach. A ball you
        dropped after a penalty counts where you dropped it. GPS can be a few yards off.
      </p>
    </div>
  );
}
