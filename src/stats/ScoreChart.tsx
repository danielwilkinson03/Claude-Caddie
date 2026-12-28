import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { toPar, totals } from '../round/round';
import type { Round } from '../types';
import { playedHoles, scoringOf } from './stats';

const WIDTH = 378;
const HEIGHT = 190;
const LEFT = 40;
const RIGHT = 14;
const TOP = 12;
const BOTTOM = 12;

const dateOf = (round: Round) => new Date(round.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Strokes over par for each round, oldest on the left. Touch anywhere to read the nearest round. */
export function ScoreChart({ rounds }: { rounds: Round[] }) {
  const points = rounds.map((round) => ({ round, over: scoringOf([round]).averageToParPer18Holes! })).reverse();
  const [picked, setPicked] = useState(points.length - 1);
  const at = Math.min(picked, points.length - 1);
  const chosen = points[at]!;

  const values = points.map((p) => p.over);
  const span = Math.max(...values) - Math.min(...values);
  const step = [2, 5, 10, 20, 50].find((s) => span / s <= 4) ?? 100;
  const low = Math.floor(Math.min(...values) / step) * step;
  const high = Math.max(low + step, Math.ceil(Math.max(...values) / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);

  const gap = (WIDTH - LEFT - RIGHT - 12) / Math.max(1, points.length - 1);
  const x = (i: number) => LEFT + 6 + i * gap;
  const y = (over: number) => TOP + ((high - over) / (high - low)) * (HEIGHT - TOP - BOTTOM);

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.type === 'pointermove' && !e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round((((e.clientX - box.left) / box.width) * WIDTH - x(0)) / gap);
    setPicked(Math.max(0, Math.min(points.length - 1, i)));
  };
  const step1 = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (by) setPicked(Math.max(0, Math.min(points.length - 1, at + by)));
  };

  const played = playedHoles(chosen.round).length;
  const total = totals(chosen.round);
  const reading = `${dateOf(chosen.round)} · ${chosen.round.courseName} · ${total.strokes} (${toPar(total.toPar)})${played === 18 ? '' : `, ${played} holes`}`;

  return (
    <figure className="chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="slider"
        tabIndex={0}
        aria-label="Strokes over par for each round"
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={at + 1}
        aria-valuetext={reading}
        onPointerDown={pick}
        onPointerMove={pick}
        onKeyDown={step1}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="grid" x1={LEFT} x2={WIDTH - RIGHT} y1={y(tick)} y2={y(tick)} />
            <text x={LEFT - 8} y={y(tick) + 5} textAnchor="end">
              {toPar(tick)}
            </text>
          </g>
        ))}
        <line className="cross" x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - BOTTOM} />
        <polyline points={points.map((p, i) => `${x(i)},${y(p.over)}`).join(' ')} />
        {points.map((p, i) => (
          <circle key={p.round.id} cx={x(i)} cy={y(p.over)} r={i === at ? 8 : 5} />
        ))}
      </svg>
      <figcaption>{reading}</figcaption>
    </figure>
  );
}
