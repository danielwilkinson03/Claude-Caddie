import { useMemo } from 'react';
import { useLink } from '../claude';
import { usePlayable } from '../course';
import { activeRound, toPar, totals } from '../round/round';
import { RoundRow } from '../round/RoundRow';
import { formatIndex, handicap } from '../stats/handicap';
import { comparableRounds, finishedRounds, overview, signed } from '../stats/stats';
import { useList } from '../storage/store';
import type { Tab } from '../ui/Tabs';
import { Icon } from '../ui/icons';
import { TabScreen } from '../ui/Screen';
import { Tile } from '../ui/Tile';
import './home.css';

interface Props {
  onStart: () => void;
  onResume: (roundId: string) => void;
  onOpenRound: (roundId: string) => void;
  onOpenTab: (tab: Tab) => void;
  onAskClaude: () => void;
  onSettings: () => void;
}

export function HomeScreen({ onStart, onResume, onOpenRound, onOpenTab, onAskClaude, onSettings }: Props) {
  const rounds = useList('rounds');
  const active = activeRound(rounds);
  const finished = useMemo(() => finishedRounds(rounds), [rounds]);
  const index = useMemo(() => handicap(rounds).index, [rounds]);
  const lastFive = useMemo(() => overview(comparableRounds(rounds).slice(0, 5)).averageToParPer18Holes, [rounds]);
  const { best18 } = useMemo(() => overview(rounds), [rounds]);
  const last = finished[0];
  const setUp = <SetUp onOpenTab={onOpenTab} onSettings={onSettings} />;

  return (
    <TabScreen
      title="Claude Caddie"
      action={
        <button className="btn quiet back" aria-label="Settings" onClick={onSettings}>
          <Icon name="settings" />
        </button>
      }
    >
      <section className="hero-card">
        <Contours />
        {active ? (
          <>
            <p>{active.courseName}</p>
            <h2>
              Hole {active.currentHole}
              {totals(active).holesScored > 0 && ` · ${toPar(totals(active).toPar)}`}
            </h2>
            <button className="btn" onClick={() => onResume(active.id)}>
              Resume round
            </button>
          </>
        ) : (
          <>
            <h2>Ready to play?</h2>
            <button className="btn" onClick={onStart}>
              Start round
            </button>
          </>
        )}
      </section>

      {!last && setUp}

      {last && (
        <button className="tiles small as-button" aria-label="See your stats" onClick={() => onOpenTab('stats')}>
          <Tile label="Handicap est." value={index === null ? null : formatIndex(index)} />
          <Tile label="Last 5 avg" value={lastFive === null ? null : signed(lastFive)} />
          <Tile label="Best 18" value={best18} />
        </button>
      )}

      <button className="btn item" onClick={onAskClaude}>
        <Icon name="ask" />
        <span className="grow">
          Ask Claude
          <small className="muted">Review a round, or find what to practice</small>
        </span>
        <Icon name="next" />
      </button>

      {last && (
        <section className="group">
          <h2>Last round</h2>
          <RoundRow round={last} onOpen={() => onOpenRound(last.id)} />
        </section>
      )}
      {last && setUp}
    </TabScreen>
  );
}

/** What the app still needs from him before it can do everything. Each line goes away once it's done. */
function SetUp({ onOpenTab, onSettings }: { onOpenTab: (tab: Tab) => void; onSettings: () => void }) {
  const clubs = useList('clubs');
  const mapped = usePlayable().some((p) => p.mapped);
  const { connected } = useLink();
  const steps = [
    { done: clubs.length > 0, title: 'Add your clubs', why: 'For club suggestions', open: () => onOpenTab('clubs') },
    { done: mapped, title: 'Download a course', why: 'For maps and distances without signal', open: () => onOpenTab('courses') },
    { done: connected !== false, title: 'Connect Claude', why: 'So Claude can see your rounds', open: onSettings },
  ].filter((step) => !step.done);
  if (!steps.length) return null;
  return (
    <section className="group">
      <h2>Still to set up</h2>
      <ul className="list">
        {steps.map(({ title, why, open }) => (
          <li key={title}>
            <button className="btn item" onClick={open}>
              <span className="grow">
                {title}
                <small className="muted">{why}</small>
              </span>
              <Icon name="next" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Height lines around a green, as in a yardage book. Decoration only. */
const Contours = () => (
  <svg className="contours" viewBox="0 0 300 200" preserveAspectRatio="xMaxYMid slice" aria-hidden>
    {[1, 1.35, 1.75, 2.2, 2.7, 3.3, 4].map((size) => (
      <path
        key={size}
        transform={`translate(236 84) scale(${size}) rotate(${size * 9})`}
        d="M-32-6C-30-24-8-26 8-24S38-16 36 2 18 26 0 24-34 14-32-6z"
      />
    ))}
    <path className="flag" d="M236 88V44l20 8-20 8" />
  </svg>
);
