import { useState } from 'react';
import { CoursePicker } from '../course';
import { newId, store } from '../storage/store';
import type { CourseSummary } from '../types';
import { Screen } from '../ui/Screen';
import { newRound } from './round';

export function StartScreen({ onBack, onStart }: { onBack: () => void; onStart: (roundId: string) => void }) {
  const [name, setName] = useState('');

  const start = (course: CourseSummary, mapped: boolean) => {
    const round = newRound(newId(), course, Date.now(), mapped);
    void store.put('rounds', round.id, round);
    onStart(round.id);
  };

  const withoutMap = (count: number) =>
    start(
      {
        id: '',
        name: name.trim() || 'Round',
        holes: Array.from({ length: count }, (_, i) => ({ number: i + 1, par: 4 })),
      },
      false,
    );

  return (
    <Screen title="Start round" onBack={onBack}>
      <CoursePicker onPick={(course) => start(course, true)} />
      <h2>Play without a map</h2>
      <p className="muted">Keep score and track shots. Every hole starts as a par 4, and you can change it as you play.</p>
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
