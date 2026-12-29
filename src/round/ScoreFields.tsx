import { useState } from 'react';
import { rememberPar } from '../course';
import { FriendScores } from '../games';
import type { Fairway, FirstPutt, HoleInfo, HoleScore, Round } from '../types';
import { countedScore, FIRST_PUTTS, scoreOf, setPar, setScore, shotsOn, toPar } from './round';

const FAIRWAY: { value: Fairway; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'hit', label: 'Hit' },
  { value: 'right', label: 'Right' },
];

const FIRST_PUTT: [FirstPutt, string][] = [
  ['under5', '0–5'],
  ['5to10', '5–10'],
  ['10to20', '10–20'],
  ['20to40', '20–40'],
  ['over40', '40+'],
];

const NAMES: Record<number, string> = { [-2]: 'eagle', [-1]: 'birdie', 0: 'par', 1: 'bogey', 2: 'double', 3: 'triple' };

/** Everything he can enter about a hole. Used during a round and when fixing a finished one. */
export function ScoreFields({
  round, hole, update,
}: {
  round: Round;
  hole: HoleInfo;
  update: (change: (latest: Round) => Round) => void;
}) {
  const { par } = hole;
  const [changingPar, setChangingPar] = useState(false);
  /** Most holes finish near par, so those scores come first and big. The rest are one tap away. */
  const [all, setAll] = useState(false);
  const near = [par - 1, par, par + 1, par + 2];
  const score = scoreOf(round, hole.number);
  const tracked = shotsOn(round, hole.number).length;
  const counted = countedScore(round, hole.number);
  const other = score.strokes === null || near.includes(score.strokes) ? null : score.strokes;
  const nameOf = (n: number) => (n > 1 && NAMES[n - par]) || toPar(n - par);
  const high = (score.strokes ?? 0) > 9;
  const onScore = (change: Partial<HoleScore>) => update((r) => setScore(r, hole.number, change));
  return (
    <>
      <div className={`score-grid ${all ? '' : 'near'}`} role="group" aria-label="Strokes">
        {(all ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : near).map((n) => (
          <button
            key={n}
            className={`btn ${score.strokes === n ? 'on' : ''} ${n === par ? 'par' : ''}`}
            aria-label={`${n} strokes`}
            aria-pressed={score.strokes === n}
            onClick={() => onScore({ strokes: score.strokes === n ? null : n })}
          >
            {n}
            <small>{nameOf(n)}</small>
          </button>
        ))}
        {all ? (
          <button
            className={`btn ${high ? 'on' : ''}`}
            aria-label="10 or more strokes"
            onClick={() => onScore({ strokes: high ? score.strokes! + 1 : 10 })}
          >
            {high ? score.strokes : '10+'}
            <small>{high ? 'tap to add' : ''}</small>
          </button>
        ) : (
          <button className={`btn ${other === null ? '' : 'on'}`} aria-label="Other scores" onClick={() => setAll(true)}>
            {other ?? '…'}
            <small>{other === null ? 'other' : nameOf(other)}</small>
          </button>
        )}
      </div>
      <FriendScores round={round} hole={hole} update={update} />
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
      {!!score.putts && (
        <div className="first-putt" role="group" aria-label="First putt">
          <span>
            <b>First putt</b> in feet, by eye
          </span>
          {FIRST_PUTT.map(([value, label]) => (
            <button
              key={value}
              className={`btn ${score.firstPutt === value ? 'on' : ''}`}
              aria-label={`First putt ${FIRST_PUTTS[value]}`}
              aria-pressed={score.firstPutt === value}
              onClick={() => onScore({ firstPutt: score.firstPutt === value ? null : value })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {par > 3 && (
        <div className="row" role="group" aria-label="Fairway">
          <span className="label">Fairway</span>
          {FAIRWAY.map(({ value, label }) => (
            <button
              key={value}
              className={`btn ${score.fairway === value ? 'on' : ''}`}
              aria-label={`Fairway ${value}`}
              onClick={() => onScore({ fairway: score.fairway === value ? null : value })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <Stepper label="Penalties" value={score.penalties} min={0} max={9} onChange={(penalties) => onScore({ penalties })} />
      {changingPar && (
        <Stepper
          label="Par"
          value={par}
          min={3}
          max={6}
          onChange={(to) => {
            update((r) => setPar(r, hole.number, to));
            rememberPar(round.courseId, round.courseName, hole.number, to);
          }}
        />
      )}
      {score.strokes === null && counted !== null ? (
        <button className="btn" onClick={() => onScore({ strokes: counted })}>
          Score {counted}?
          <small>
            {[
              `${tracked} marked ${tracked === 1 ? 'shot' : 'shots'}`,
              `${score.putts} ${score.putts === 1 ? 'putt' : 'putts'}`,
              ...(score.penalties ? [`${score.penalties} ${score.penalties === 1 ? 'penalty' : 'penalties'}`] : []),
            ].join(' + ')}
          </small>
        </button>
      ) : (
        <p className="muted">
          Strokes include putts and penalties.{tracked > 0 && ` You marked ${tracked} ${tracked === 1 ? 'shot' : 'shots'}.`}
        </p>
      )}
      {!changingPar && (
        <button className="btn quiet" onClick={() => setChangingPar(true)}>
          Not a par {par}? Change it
        </button>
      )}
    </>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="row" role="group" aria-label={label}>
      <span className="label">{label}</span>
      <button className="btn" aria-label={`Lower ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <b className="stepper">{value}</b>
      <button className="btn" aria-label={`Raise ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}
