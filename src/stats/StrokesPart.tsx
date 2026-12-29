import { useMemo } from 'react';
import { useSavedCourses } from '../course/saved';
import { useList } from '../storage/store';
import type { Round } from '../types';
import { Tile } from '../ui/Tile';
import { BIG_NUMBERS_NEEDED, bigNumbers, CAUSES, type BigNumbers, type Cause } from './bigNumbers';
import { savedPlace } from './insights';
import { plural } from './stats';
import { GAME_PARTS, HOLES_NEEDED, strokesGained, type NotCounted, type StrokesGained } from './strokesGained';

/** The Strokes page of the statistics: where they go, and what causes the big numbers. */
export function StrokesPart({ rounds }: { rounds: Round[] }) {
  // Not used directly, but a new map or marked green can make more holes count.
  const courses = useSavedCourses();
  const notes = useList('courseNotes');
  const strokes = useMemo(() => strokesGained(rounds, savedPlace), [rounds, courses, notes]);
  const big = useMemo(() => bigNumbers(rounds, savedPlace), [rounds, courses, notes]);
  return (
    <>
      <p className="muted">From your last {rounds.length === 1 ? 'round' : `${rounds.length} rounds`}.</p>
      <WhereStrokesGo strokes={strokes} />
      <BigNumbersCard big={big} />
    </>
  );
}

const amount = (lost: number) => (lost < 0 ? `+${(-lost).toFixed(1)}` : lost.toFixed(1));

function StrokeBar({ label, lost, usual, longest }: { label: string; lost: number; usual?: number; longest: number }) {
  const place = (n: number) => `${(Math.max(0, n) / longest) * 100}%`;
  return (
    <li className="club">
      <b>{label}</b>
      <span className="big">{amount(lost)}</span>
      <span className="track">
        <i style={{ width: place(lost) }} />
        {usual !== undefined && <i className="usual" style={{ left: place(usual) }} />}
      </span>
      {usual !== undefined && <small>usual {usual.toFixed(1)}</small>}
    </li>
  );
}

function WhereStrokesGo({ strokes: s }: { strokes: StrokesGained }) {
  const { parts, simple, penalties, biggest, standsOut } = s;
  const longest = Math.max(1, penalties ?? 0, ...(parts ?? []).flatMap((p) => [p.lost, p.usual]), simple?.driving ?? 0, simple?.afterTheDrive ?? 0);
  // Penalties aren't a part of the game, but they can still be the biggest cost.
  const worst = Math.max(0, ...(parts ?? []).map((p) => p.lost));
  const lead = (penalties ?? 0) > worst ? 'penalties' : biggest;
  return (
    <section className="stats panel">
      <h2>Where your strokes go</h2>
      {!parts && !simple ? (
        <p>
          <b>Not enough recorded yet.</b> {s.holesCounted} of the {HOLES_NEEDED} holes it needs have everything: each
          shot marked, putts entered, and the green on the map.
        </p>
      ) : (
        <>
          {parts && (
            <p>
              {lead ? (
                <>
                  <b>{lead === 'penalties' ? 'Penalty strokes' : GAME_PARTS[lead]}</b>{' '}
                  {lead === 'penalties' || lead === 'approach' ? 'cost' : 'costs'} you the most.{' '}
                </>
              ) : (
                <>No part of your game loses strokes to a tour average. </>
              )}
              {standsOut === null
                ? 'No part stands out from golfers with a similar total.'
                : standsOut === lead
                  ? 'It also stands out most from golfers with a similar total.'
                  : `Next to golfers with a similar total, ${GAME_PARTS[standsOut].toLowerCase()} stands out most.`}
            </p>
          )}
          <p className="muted">Estimated strokes lost per 18 holes, next to a tour average.</p>
          <ul className="bars">
            {parts?.map((p) => <StrokeBar key={p.part} label={GAME_PARTS[p.part]} lost={p.lost} usual={p.usual} longest={longest} />)}
            {simple && (
              <>
                <StrokeBar label="Driving" lost={simple.driving} longest={longest} />
                <StrokeBar label="Everything after the drive" lost={simple.afterTheDrive} longest={longest} />
              </>
            )}
            <StrokeBar label="Penalty strokes" lost={penalties!} longest={longest} />
          </ul>
          {simple && (
            <p>
              Approach shots, short game and putting get their own lines once {HOLES_NEEDED} holes also have the length of the
              first putt. {s.holesWithEverything} have it so far.
            </p>
          )}
          <p className="muted">
            From {s.holesCounted} of the {s.holesPlayed} holes you played.
            {s.holesCounted < HOLES_NEEDED * 3 && ' With this few, a couple of odd holes can change the answer.'}
          </p>
        </>
      )}
      <LeftOut strokes={s} />
      <details>
        <summary>How it&apos;s worked out</summary>
        <p>
          Each shot is compared with how many strokes tour players average from the same place. The averages come from
          Mark Broadie&apos;s published research, so this is an estimate.
        </p>
        <p>
          The short game is every shot from inside 100 yards. Tee shots on par 3s count as approach shots. Penalty strokes
          have their own line, because the app doesn&apos;t know which shot caused them.
        </p>
        <p>
          The line marked &quot;usual&quot; is how golfers with a similar total lose their strokes. It comes from
          Broadie&apos;s amateur research, and from Arccos figures for how driving and approach shots compare.
        </p>
        <p>
          Fairway, rough and sand come from the fairway you recorded and the course map. Where neither says, it
          assumes halfway between fairway and rough. It can&apos;t tell when trees were in your way. Shots are measured
          to your flag spot, or to the middle of the green.
        </p>
        {s.holesWithTappedSpots > 0 && (
          <p>{plural(s.holesWithTappedSpots, 'hole')} used a spot you showed on the map, which is less exact than GPS.</p>
        )}
      </details>
    </section>
  );
}

const WHY: Record<NotCounted, string> = {
  'shots-missing': "where the shots you marked, putts and penalties don't add up to your score",
  'no-putts': 'without putts entered',
  'no-first-putt': 'where you drove the green, without the first putt’s length',
  'no-green': 'without a green on the map',
  'no-position': 'with a shot that has no good GPS position',
};

function LeftOut({ strokes: { notCounted, holesMissingFirstPutt, parts } }: { strokes: StrokesGained }) {
  const lines = (Object.keys(WHY) as NotCounted[])
    .filter((why) => notCounted[why] > 0 && !(parts && why === 'no-first-putt'))
    .map((why) => `${plural(notCounted[why], 'hole')} ${WHY[why]}.`);
  if (parts && holesMissingFirstPutt) lines.push(`${plural(holesMissingFirstPutt, 'hole')} without the first putt’s length.`);
  if (!lines.length) return null;
  return (
    <div>
      <b>Left out:</b>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

const FIX: Record<Cause, string> = {
  penalty: 'A safer club or target where there is trouble may save the most.',
  threePutt: 'Getting the first putt close may save the most.',
  aroundGreen: 'Getting the first chip or bunker shot onto the green may save the most.',
  gettingThere: 'Getting to the green in fewer shots may save the most.',
};

function BigNumbersCard({ big }: { big: BigNumbers }) {
  const { count, per18Holes, causes, notEnoughRecorded, usual } = big;
  const explained = count - notEnoughRecorded;
  return (
    <section className="stats panel">
      <h2>What causes your big numbers</h2>
      {count === 0 ? (
        <p>No double bogeys or worse in {plural(big.holesPlayed, 'hole')}.</p>
      ) : (
        <>
          <p>
            {usual ? (
              <>
                Most common: <b>{CAUSES[usual].toLowerCase()}</b>. {FIX[usual]}
              </>
            ) : explained < BIG_NUMBERS_NEEDED ? (
              `It takes ${BIG_NUMBERS_NEEDED} explained holes to call something your usual cause.`
            ) : notEnoughRecorded > 0 ? (
              'Too many are unexplained to say which cause is the usual one.'
            ) : (
              'No single cause leads.'
            )}
          </p>
          <div className="tiles">
            <Tile label="Doubles or worse" value={count} />
            <Tile label="Per 18 holes" value={per18Holes?.toFixed(1)} />
          </div>
          <ul className="bars">
            {causes.map(({ cause, holes }) => (
              <li key={cause} className="club">
                <b>{CAUSES[cause]}</b>
                <span className="big">{holes}</span>
                <span className="track">
                  <i style={{ width: `${(holes / count) * 100}%` }} />
                </span>
                <small>of {count}</small>
              </li>
            ))}
          </ul>
          <p className="muted">One hole can have more than one cause.</p>
          {notEnoughRecorded > 0 && (
            <p>
              <b>Not enough recorded</b> to explain {notEnoughRecorded} of them. Marking every shot and entering your putts
              fixes that.
            </p>
          )}
        </>
      )}
    </section>
  );
}
