import { useState } from 'react';
import { ClaudeScreen } from './claude';
import { ClubsScreen } from './clubs/ClubsScreen';
import { CourseHeights, CoursePreview, CoursesScreen, DrawScreen } from './course';
import { usePhotoDownloads } from './course/photos';
import { propertyId, useSavedCourses } from './course/saved';
import { HomeScreen } from './home/HomeScreen';
import { HistoryScreen } from './round/HistoryScreen';
import { RoundDetail } from './round/RoundDetail';
import { RoundScreen } from './round/RoundScreen';
import { EMPTY_START, StartScreen } from './round/StartScreen';
import { activeRound, toPar, totals } from './round/round';
import { startRound } from './round/start';
import { StatsScreen } from './stats';
import { SettingsScreen } from './SettingsScreen';
import { store, useList, useSaveError } from './storage/store';
import type { Round } from './types';
import { Icon } from './ui/icons';
import { isTab, Tabs, type Tab } from './ui/Tabs';

type View =
  | { name: Tab | 'start' | 'settings' }
  | { name: 'round'; id: string }
  | { name: 'preview'; courseId: string }
  | { name: 'draw'; courseId: string; back: View }
  | { name: 'finished'; id: string; back: View }
  | { name: 'claude'; roundId: string | null; hole: number | null; back: View };

export function App() {
  const active = activeRound(useList('rounds'));
  // Reopening the app mid-round goes straight back to the hole.
  const [view, setView] = useState<View>(active ? { name: 'round', id: active.id } : { name: 'home' });
  const [startDraft, setStartDraft] = useState(EMPTY_START);
  const saveError = useSaveError();
  const courses = useSavedCourses();
  const playing = view.name === 'round' ? active : null;
  usePhotoDownloads(playing ? courses.filter((c) => playing.courseId && propertyId(playing.courseId) === c.id) : courses);
  const home = () => setView({ name: 'home' });
  const play = (id: string) => setView({ name: 'round', id });
  const openRound = (id: string) => setView({ name: 'finished', id, back: view });
  const draw = (courseId: string) => setView({ name: 'draw', courseId, back: view });
  const askClaude = (roundId: string | null, hole: number | null) => setView({ name: 'claude', roundId, hole, back: view });

  return (
    <>
      {saveError && (
        <div className="save-error" role="alert">
          <span>Not saved to the phone yet. Keep the app open.</span>
          <button className="btn" onClick={() => void store.retry()}>
            Try again
          </button>
        </div>
      )}
      {view.name !== 'round' && <CourseHeights />}
      {view.name === 'home' && (
        <HomeScreen
          onStart={() => {
            setStartDraft(EMPTY_START);
            setView({ name: 'start' });
          }}
          onResume={play}
          onOpenRound={openRound}
          onOpenTab={(tab) => setView({ name: tab })}
          onAskClaude={() => askClaude(null, null)}
          onSettings={() => setView({ name: 'settings' })}
        />
      )}
      {view.name === 'rounds' && <HistoryScreen onOpen={openRound} />}
      {view.name === 'stats' && <StatsScreen onAskClaude={() => askClaude(null, null)} />}
      {view.name === 'clubs' && <ClubsScreen />}
      {view.name === 'courses' && (
        <CoursesScreen
          onPick={active ? null : (course, tee) => play(startRound(course, tee))}
          onLook={(courseId) => setView({ name: 'preview', courseId })}
          onDraw={draw}
        />
      )}
      {view.name === 'preview' && (
        <CoursePreview courseId={view.courseId} onBack={() => setView({ name: 'courses' })} />
      )}
      {view.name === 'draw' && <DrawScreen courseId={view.courseId} onBack={() => setView(view.back)} />}
      {view.name === 'start' && <StartScreen draft={startDraft} onDraft={setStartDraft} onBack={home} onStart={play} onDraw={draw} />}
      {view.name === 'round' && (
        <RoundScreen
          roundId={view.id}
          onExit={home}
          onFinish={() => setView({ name: 'finished', id: view.id, back: { name: 'home' } })}
          onAskClaude={(hole) => askClaude(view.id, hole)}
        />
      )}
      {view.name === 'finished' && (
        <RoundDetail roundId={view.id} onBack={() => setView(view.back)} onAskClaude={() => askClaude(view.id, null)} />
      )}
      {view.name === 'claude' && (
        <ClaudeScreen roundId={view.roundId} hole={view.hole} onClose={() => setView(view.back)} />
      )}
      {view.name === 'settings' && <SettingsScreen onBack={home} />}
      {active && isTab(view.name) && view.name !== 'home' && <RoundBar round={active} onResume={() => play(active.id)} />}
      {isTab(view.name) && <Tabs current={view.name} onOpen={(tab) => setView({ name: tab })} />}
    </>
  );
}

/** The way back to a round in progress from anywhere in the menus. */
function RoundBar({ round, onResume }: { round: Round; onResume: () => void }) {
  const sum = totals(round);
  return (
    <button className="round-bar" onClick={onResume}>
      <span className="grow">
        Hole {round.currentHole}
        {sum.holesScored > 0 && ` · ${toPar(sum.toPar)}`}
      </span>
      Resume round
      <Icon name="next" />
    </button>
  );
}
