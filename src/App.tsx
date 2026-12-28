import { useState } from 'react';
import { ClaudeScreen } from './claude';
import { ClubsScreen } from './clubs/ClubsScreen';
import { PreviewScreen } from './course';
import { usePhotoDownloads } from './course/photos';
import { propertyId, useSavedCourses } from './course/saved';
import { HistoryScreen } from './round/HistoryScreen';
import { RoundScreen } from './round/RoundScreen';
import { StartScreen } from './round/StartScreen';
import { activeRound, toPar, totals } from './round/round';
import { StatsScreen } from './stats';
import { SettingsScreen } from './SettingsScreen';
import { store, useList, useSaveError } from './storage/store';

type View =
  | { name: 'home' | 'start' | 'clubs' | 'history' | 'stats' | 'settings' | 'preview' }
  | { name: 'round'; id: string }
  | { name: 'claude'; roundId: string | null; hole: number | null; back: View };

export function App() {
  const active = activeRound(useList('rounds'));
  // Reopening the app mid-round goes straight back to the hole.
  const [view, setView] = useState<View>(active ? { name: 'round', id: active.id } : { name: 'home' });
  const saveError = useSaveError();
  const courses = useSavedCourses();
  usePhotoDownloads(active ? courses.filter((c) => active.courseId && propertyId(active.courseId) === c.id) : courses);
  const home = () => setView({ name: 'home' });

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
      {view.name === 'home' && (
        <main className="screen home">
          <h1>Claude Caddie</h1>
          {active ? (
            <button className="btn primary huge" onClick={() => setView({ name: 'round', id: active.id })}>
              Resume round
              <small>
                {active.courseName} · hole {active.currentHole} · {toPar(totals(active).toPar)}
              </small>
            </button>
          ) : (
            <button className="btn primary huge" onClick={() => setView({ name: 'start' })}>
              Start round
            </button>
          )}
          <button
            className="btn huge"
            onClick={() => setView({ name: 'claude', roundId: null, hole: null, back: { name: 'home' } })}
          >
            Ask Claude
          </button>
          <button className="btn" onClick={() => setView({ name: 'preview' })}>
            Preview a course
          </button>
          <div className="spacer" />
          <nav className="row">
            <button className="btn" onClick={() => setView({ name: 'history' })}>
              Rounds
            </button>
            <button className="btn" onClick={() => setView({ name: 'stats' })}>
              Stats
            </button>
          </nav>
          <nav className="row">
            <button className="btn" onClick={() => setView({ name: 'clubs' })}>
              Clubs
            </button>
            <button className="btn" onClick={() => setView({ name: 'settings' })}>
              Settings
            </button>
          </nav>
        </main>
      )}
      {view.name === 'start' && <StartScreen onBack={home} onStart={(id) => setView({ name: 'round', id })} />}
      {view.name === 'round' && (
        <RoundScreen
          roundId={view.id}
          onExit={home}
          onAskClaude={(hole) => setView({ name: 'claude', roundId: view.id, hole, back: view })}
        />
      )}
      {view.name === 'claude' && (
        <ClaudeScreen roundId={view.roundId} hole={view.hole} onClose={() => setView(view.back)} />
      )}
      {view.name === 'preview' && <PreviewScreen onBack={home} />}
      {view.name === 'clubs' && <ClubsScreen onBack={home} />}
      {view.name === 'history' && (
        <HistoryScreen
          onBack={home}
          onAskClaude={(roundId) => setView({ name: 'claude', roundId, hole: null, back: { name: 'history' } })}
        />
      )}
      {view.name === 'stats' && (
        <StatsScreen
          onBack={home}
          onAskClaude={() => setView({ name: 'claude', roundId: null, hole: null, back: { name: 'stats' } })}
        />
      )}
      {view.name === 'settings' && <SettingsScreen onBack={home} />}
    </>
  );
}
