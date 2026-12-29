import { StartOutlook } from '../conditions/StartOutlook';
import { CoursePicker, ownCourse, playingOrder, teeFor } from '../course';
import { GroupForm, lastGroup } from '../games';
import { tidyGroup } from '../games/games';
import { store } from '../storage/store';
import type { CourseSummary, Group, TeeRating } from '../types';
import { Screen } from '../ui/Screen';
import { Switch } from '../ui/Switch';
import { startRound } from './start';

/** What he has filled in, kept while he sets up a course and comes back. */
export interface StartDraft {
  name: string;
  group: Group | null;
}
export const EMPTY_START: StartDraft = { name: '', group: null };

export function StartScreen({ draft: { name, group }, onDraft, onBack, onStart, onDraw }: { draft: StartDraft; onDraft: (draft: StartDraft) => void; onBack: () => void; onStart: (roundId: string) => void; onDraw: (courseId: string) => void }) {
  const setName = (to: string) => onDraft({ name: to, group });
  const setGroup = (to: Group | null) => onDraft({ name, group: to });

  const start = (course: CourseSummary, tee: TeeRating | null, known = true) =>
    onStart(startRound(course, tee, known, group && tidyGroup(group)));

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
      <StartOutlook />
      <Switch
        label="Playing with others"
        about="Keep their scores and play side games"
        on={group !== null}
        onChange={(on) => setGroup(on ? lastGroup() : null)}
      />
      {group && (
        <section className="panel">
          <GroupForm group={group} onChange={setGroup} />
        </section>
      )}
      <CoursePicker onPick={start} onDraw={onDraw} />
      <h2>Play without a map</h2>
      <p className="muted">Holes start as par 4, and you can change them as you play. Type a name to keep the course and any greens you mark.</p>
      <input placeholder="Course name (optional)" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="row">
        <button className="btn" onClick={() => withoutMap(18)}>
          18 holes
        </button>
        <button className="btn" onClick={() => withoutMap(9)}>
          9 holes
        </button>
      </div>
    </Screen>
  );
}
