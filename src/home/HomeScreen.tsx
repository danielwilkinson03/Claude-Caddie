import { useMemo } from 'react';
import { SuggestionsWaiting, useLink } from '../claude';
import { bagOf } from '../clubs/clubs';
import { usePlayable } from '../course';
import { activeRound, toPar, totals } from '../round/round';
import { dateOf } from '../round/RoundRow';
import { PaperCard } from '../round/Scorecard';
import { GoalGlance } from '../stats/GoalCard';
import { formatIndex, handicap } from '../stats/handicap';
import { finishedRounds, overview } from '../stats/stats';
import { useList } from '../storage/store';
import type { Tab } from '../ui/Tabs';
import { Icon } from '../ui/icons';
import { TabScreen } from '../ui/Screen';
import { UpdateNotice } from '../UpdateNotice';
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
  const { best18 } = useMemo(() => overview(rounds), [rounds]);
  const bag = bagOf(useList('clubs')).length;
  const courses = usePlayable().length;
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
      <button className="hero-card" onClick={active ? () => onResume(active.id) : onStart}>
        <GreenPicture />
        <span className="hero-words">
          <b>{active ? 'Resume round' : 'Start round'}</b>
          {active && (
            <>
              <span>
                Hole {active.currentHole}
                {totals(active).holesScored > 0 && ` · ${toPar(totals(active).toPar)}`}
              </span>
              <span>{active.courseName}</span>
            </>
          )}
        </span>
      </button>

      {!active && <UpdateNotice />}
      {!last && setUp}

      <div className="home-tiles">
        <HomeTile tab="stats" title="Stats" about="Handicap estimate" value={index === null ? '–' : formatIndex(index)} onOpen={onOpenTab} />
        <HomeTile tab="rounds" title="Rounds" about={best18 === null ? 'Finished' : `Best 18: ${best18}`} value={finished.length} onOpen={onOpenTab} />
        <HomeTile tab="clubs" title="Clubs" about="In the bag" value={bag} onOpen={onOpenTab} />
        <HomeTile tab="courses" title="Courses" about="Saved on this phone" value={courses} onOpen={onOpenTab} />
      </div>

      <SuggestionsWaiting onOpen={onAskClaude} />
      <GoalGlance onOpen={() => onOpenTab('stats')} />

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
          <button className="btn item last-round" onClick={() => onOpenRound(last.id)}>
            <span className="last-head">
              <span className="grow">
                {last.courseName}
                <small className="muted">{dateOf(last)}</small>
              </span>
              <span className="big">{totals(last).holesScored ? totals(last).strokes : '–'}</span>
            </span>
            <PaperCard round={last} />
          </button>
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
    { done: connected !== false, title: 'Connect Claude', why: 'Optional. So Claude can see your rounds', open: onSettings },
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

function HomeTile({ tab, title, about, value, onOpen }: {
  tab: Exclude<Tab, 'home'>;
  title: string;
  about: string;
  value: string | number;
  onOpen: (tab: Tab) => void;
}) {
  return (
    <button className={`home-tile ${tab}`} onClick={() => onOpen(tab)}>
      <span>
        <Icon name={tab} />
        <b>{value}</b>
      </span>
      <span>
        <b>{title}</b>
        <small>{about}</small>
      </span>
    </button>
  );
}

/** A made-up green, only for decoration. */
const GreenPicture = () => (
  <svg className="hero-picture" viewBox="60 14 200 215" preserveAspectRatio="xMidYMid slice" aria-hidden>
    <path className="fairway" d="M70 470C78 300 100 262 112 235C130 195 140 150 150 122C154 98 204 98 208 122C206 170 200 215 184 262C166 316 172 390 190 470Z" />
    <path className="water" d="M48 176C80 168 112 178 116 198C120 220 96 224 74 222C48 220 30 216 28 200C27 186 34 180 48 176Z" />
    <ellipse className="green" cx="178" cy="70" rx="33" ry="36" />
    <path className="sand" d="M214 122C230 112 250 120 250 136C250 150 232 152 222 146C210 142 204 130 214 122Z" />
    <path className="flag" d="M178 70V40l15 6-15 6" />
  </svg>
);
