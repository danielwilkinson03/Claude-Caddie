import { useMemo } from 'react';
import { MIN_SHOTS } from '../clubs/clubs';
import { toPar } from '../round/round';
import { useList } from '../storage/store';
import { Choice } from '../ui/Choice';
import { Icon } from '../ui/icons';
import { useRemembered } from '../ui/remember';
import { TabScreen } from '../ui/Screen';
import { Tile } from '../ui/Tile';
import { GoalCard, STATS_PART } from './GoalCard';
import { formatIndex, handicap, type Handicap, type LeftOut } from './handicap';
import { ScoreChart } from './ScoreChart';
import { clubSpreads, comparableRounds, finishedRounds, percent, plural, scoringOf, signed, trend, type ClubSpread } from './stats';
import { StrokesPart } from './StrokesPart';
import './stats.css';

const RECENT = 20;

const PARTS = [['overview', 'Overview'], ['strokes', 'Strokes'], ['scoring', 'Scoring'], ['clubs', 'Clubs']] as const;
const SPANS = [[5, 'Last 5'], [RECENT, `Last ${RECENT}`], [Infinity, 'All']] as const;

export function StatsScreen({ onAskClaude }: { onAskClaude: () => void }) {
  const rounds = useList('rounds');
  const clubs = useList('clubs');
  const [part, setPart] = useRemembered<(typeof PARTS)[number][0]>(STATS_PART, 'overview');
  const [span, setSpan] = useRemembered<number>('stats span', RECENT);
  const finished = useMemo(() => finishedRounds(rounds), [rounds]);
  const comparable = useMemo(() => comparableRounds(rounds).slice(0, RECENT), [rounds]);
  const estimate = useMemo(() => handicap(rounds), [rounds]);
  const spreads = useMemo(() => clubSpreads(clubs, rounds).filter((s) => s.shots > 0), [clubs, rounds]);
  const empty = <p>Finish a round and your statistics appear here.</p>;

  return (
    <TabScreen title="Stats">
      <Choice label="Statistics" options={PARTS} value={part} onChange={setPart} />
      {part === 'overview' &&
        (finished.length === 0 ? (
          empty
        ) : (
          <>
            <HandicapCard estimate={estimate} />
            <GoalCard rounds={rounds} />
            <button className="btn primary with-icon" onClick={onAskClaude}>
              <Icon name="ask" />
              Ask Claude about your game
            </button>
            {comparable.length >= 2 && (
              <section className="stats panel">
                <h2>Scores</h2>
                <p className="muted">Strokes over par, scaled to 18 holes. Touch a round to see it.</p>
                <ScoreChart rounds={comparable} />
              </section>
            )}
            <Trend trend={trend(rounds)} />
          </>
        ))}
      {part === 'strokes' && (finished.length === 0 ? empty : <StrokesPart rounds={finished.slice(0, RECENT)} />)}
      {part === 'scoring' &&
        (finished.length === 0 ? (
          empty
        ) : (
          <>
            {finished.length > 5 && (
              <Choice
                label="Rounds counted"
                options={SPANS.filter(([n]) => n <= RECENT || finished.length > RECENT)}
                value={span}
                onChange={setSpan}
              />
            )}
            <Breakdown rounds={finished.slice(0, span)} />
          </>
        ))}
      {part === 'clubs' &&
        (spreads.length > 0 ? (
          <ClubDistances spreads={spreads} />
        ) : (
          <p>Mark your shots during a round and choose the club. How far each one goes appears here.</p>
        ))}
    </TabScreen>
  );
}

const WHY: Record<LeftOut, (rounds: string) => string> = {
  'no-rating': (rounds) => `${rounds} without a course rating and slope. Both are printed on the scorecard.`,
  'wrong-rating': (rounds) => `${rounds} where the rating is for a different number of holes than you played.`,
  'missing-scores': (rounds) => `${rounds} with a hole that has no score.`,
};

function HandicapCard({ estimate }: { estimate: Handicap }) {
  const { index, holesNeeded, rounds, leftOut } = estimate;
  const reasons = (Object.keys(WHY) as LeftOut[]).filter((why) => leftOut[why] > 0);
  const counting = rounds.filter((r) => r.counts).length;
  return (
    <section className="stats handicap panel">
      <h2>Handicap estimate</h2>
      {index === null ? (
        <p>
          <b>Not enough rounds yet.</b> It takes {plural(holesNeeded, 'more hole')} with every hole scored and the
          course&apos;s rating and slope entered.
        </p>
      ) : (
        <>
          <p className="hero">{formatIndex(index)}</p>
          <p>
            {counting === 1 ? 'From your best round' : `From your best ${counting} rounds`} of the last {rounds.length}.
            {rounds.length < RECENT && ' It gets steadier as you play, up to 20 rounds.'}
          </p>
        </>
      )}
      <details>
        <summary>How it&apos;s worked out</summary>
        <p>
          It follows the World Handicap System, but it isn&apos;t official. It leaves out the daily adjustment for
          playing conditions.
        </p>
        {index !== null && [3, 4, 6].includes(rounds.length) && (
          <p>With this few rounds, the rules also take {rounds.length === 3 ? '2 strokes' : '1 stroke'} off.</p>
        )}
        {estimate.usesNineHoles && (
          <p>Nine-hole rounds are completed with an expected score for the other nine. The official table for that isn&apos;t published, so a close match is used.</p>
        )}
        {estimate.guessedLimits && (
          <p>Some courses have no hole handicaps saved, so a very bad hole may count one stroke too many.</p>
        )}
        {index !== null && (
          <table>
            <thead>
              <tr>
                <th>Round</th>
                <th>Adjusted score</th>
                <th>Differential</th>
              </tr>
            </thead>
            <tbody>
              {rounds.map(({ round, adjustedScore, differential, counts }) => (
                <tr key={round.id} className={counts ? 'counts' : undefined}>
                  <td>
                    {new Date(round.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
                    {round.courseName}
                    {counts && <small>Counts now</small>}
                  </td>
                  <td>{adjustedScore}</td>
                  <td>{differential!.toFixed(1).replace('-', '−')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
      {reasons.length > 0 && (
        <div>
          <b>Left out:</b>
          {reasons.map((why) => (
            <p key={why}>{WHY[why](plural(leftOut[why], 'round'))}</p>
          ))}
        </div>
      )}
    </section>
  );
}

function Trend({ trend: t }: { trend: ReturnType<typeof trend> }) {
  if (!t.lastFive)
    return (
      <section className="stats panel">
        <h2>Trend</h2>
        <p>Play {plural(t.roundsNeeded, 'more round')} of nine holes or more to compare your last five with the five before.</p>
      </section>
    );
  const { lastFive: now, fiveBefore: before } = t;
  const rows: [string, number | null, number | null, (n: number) => string][] = [
    ['Over par', before.toParPer18Holes, now.toParPer18Holes, signed],
    ['Fairways hit', before.fairwaysHitPercent, now.fairwaysHitPercent, (n) => `${n}%`],
    ['Greens hit', before.greensInRegulationPercent, now.greensInRegulationPercent, (n) => `${n}%`],
    ['Putts', before.puttsPer18Holes, now.puttsPer18Holes, (n) => n.toFixed(1)],
    ['Penalties', before.penaltiesPer18Holes, now.penaltiesPer18Holes, (n) => n.toFixed(1)],
  ];
  return (
    <section className="stats panel">
      <h2>Trend</h2>
      <p className="muted">Over par, putts and penalties are per 18 holes.</p>
      <table>
        <thead>
          <tr>
            <th />
            <th>5 before</th>
            <th>Last 5</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, was, is, show]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{was === null ? '–' : show(was)}</td>
              <td>
                <b>{is === null ? '–' : show(is)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A labelled bar whose length is its share of the whole. */
function Bar({ label, count, of }: { label: string; count: number; of: number }) {
  return (
    <li className="bar">
      <span>{label}</span>
      <span className="track">
        <i style={{ width: `${(count / of) * 100}%` }} />
      </span>
      <b>{percent(count, of)}%</b>
    </li>
  );
}

function Breakdown({ rounds }: { rounds: Parameters<typeof scoringOf>[0] }) {
  const s = useMemo(() => scoringOf(rounds), [rounds]);
  const over = (n: number | null) => (n === null ? null : n === 0 ? toPar(0) : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}`);
  return (
    <>
      <p className="muted">From your last {rounds.length === 1 ? 'round' : `${rounds.length} rounds`}.</p>
      <section className="stats panel">
        <h2>Average over par</h2>
        <div className="tiles">
          <Tile label="Par 3s" value={over(s.averageToParOnPar3s)} />
          <Tile label="Par 4s" value={over(s.averageToParOnPar4s)} />
          <Tile label="Par 5s" value={over(s.averageToParOnPar5s)} />
        </div>
        <ul className="bars">
          <Bar label="Birdie or better" count={s.birdiesOrBetter} of={s.holesScored} />
          <Bar label="Par" count={s.pars} of={s.holesScored} />
          <Bar label="Bogey" count={s.bogeys} of={s.holesScored} />
          <Bar label="Double or worse" count={s.doublesOrWorse} of={s.holesScored} />
        </ul>
      </section>
      <section className="stats panel">
        <h2>Fairways</h2>
        {s.fairwaysRecorded ? (
          <>
            <ul className="bars">
              <Bar label="Missed left" count={s.fairwaysMissedLeft} of={s.fairwaysRecorded} />
              <Bar label="Hit" count={s.fairwaysHit} of={s.fairwaysRecorded} />
              <Bar label="Missed right" count={s.fairwaysMissedRight} of={s.fairwaysRecorded} />
            </ul>
            <p className="muted">From {plural(s.fairwaysRecorded, 'tee shot')} you recorded.</p>
          </>
        ) : (
          <p>None recorded yet.</p>
        )}
      </section>
      <section className="stats panel">
        <h2>Greens and putting</h2>
        {s.holesWithPuttsRecorded ? (
          <>
            <ul className="bars">
              <Bar label="Greens hit" count={s.greensInRegulation} of={s.holesWithPuttsRecorded} />
              <Bar label="Three putts or more" count={s.threePuttsOrWorse} of={s.holesWithPuttsRecorded} />
            </ul>
            <div className="tiles">
              <Tile label="Putts per hole" value={s.averagePuttsPerHole?.toFixed(2)} />
              <Tile label="Putts per 18" value={s.puttsPer18Holes?.toFixed(1)} />
            </div>
            <p className="muted">
              From {plural(s.holesWithPuttsRecorded, 'hole')} with putts recorded. A green is hit when you reach it with
              two putts left for par.
            </p>
          </>
        ) : (
          <p>No putts recorded yet. Greens hit are worked out from them too.</p>
        )}
      </section>
      <section className="stats panel">
        <h2>Penalties</h2>
        <div className="tiles">
          <Tile label="Total strokes" value={s.penalties} />
          <Tile label="Per 18 holes" value={s.penaltiesPer18Holes?.toFixed(1)} />
        </div>
      </section>
    </>
  );
}

function ClubDistances({ spreads }: { spreads: ClubSpread[] }) {
  const longest = Math.max(...spreads.map((s) => (s.enough ? s.yards!.to : 0)));
  const place = (yards: number) => `${(yards / longest) * 100}%`;
  return (
    <section className="stats panel">
      <h2>Club distances</h2>
      <p className="muted">
        Your middle shot, and the range that half your shots fall in. From every round, measured by GPS, including roll.
      </p>
      <ul className="bars">
        {spreads.map(({ club, shots, enough, yards }) => (
          <li key={club.id} className="club">
            <span className="grow">
              <b>{club.name}</b>{' '}
              <small className="muted">
                {enough ? plural(shots, 'shot') : `${plural(shots, 'shot')} so far, needs ${MIN_SHOTS}`}
              </small>
            </span>
            {enough && yards && (
              <>
                <span className="big">{yards.median} yd</span>
                <span className="track">
                  <i style={{ left: place(yards.from), width: `max(4px, ${place(yards.to - yards.from)})` }} />
                </span>
                <small>
                  {yards.from} to {yards.to}
                </small>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
