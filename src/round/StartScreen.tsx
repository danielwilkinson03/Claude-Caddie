import { useState } from 'react';
import { CoursePicker, ownCourse, playingOrder, teeFor } from '../course';
import { newId, store } from '../storage/store';
import type { CourseSummary, TeeRating } from '../types';
import { Screen } from '../ui/Screen';
import { newRound } from './round';

export function StartScreen({ onBack, onStart }: { onBack: () => void; onStart: (roundId: string) => void }) {
  const [name, setName] = useState('');

  const start = (course: CourseSummary, tee: TeeRating | null, known = true) => {
    const round = { ...newRound(newId(), course, Date.now(), known), tee };
    void store.put('rounds', round.id, round);
    onStart(round.id);
  };

  const withoutMap = (count: 9 | 18) => {
    const own = ownCourse(store.list('courseNotes'), name, count);
    const course = { ...own, holes: playingOrder(own.holes, count === 9 ? 'front' : 'all') };
    // With no name there is nothing to find it by next time, so it isn't kept.
    if (!name.trim()) return start({ ...course, name: 'Round' }, null, false);
    void store.put('courseNotes', own.id, own);
    start(course, teeFor(own, own.holes.length, count));
  };

  return (
    <Screen title="Start round" onBack={onBack}>
      <CoursePicker onPick={start} />
      <h2>Play without a map</h2>
      <p className="muted">Keep score and track shots. Holes start as par 4, and you can change them as you play. Type a name to have the app remember the course and any greens you mark.</p>
      <input placeholder="Course name (optional)" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="row">
        <button className="btn primary" onClick={() => withoutMap(18)}>
          18 holes
        </button>
        <button className="btn primary" onClick={() => withoutMap(9)}>
          9 holes
        </button>
      </div>
    </Screen>
  );
}
