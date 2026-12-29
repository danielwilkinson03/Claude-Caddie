import { TabScreen } from '../ui/Screen';
import { CoursePicker } from './CoursePicker';
import type { Pick } from './CoursePicker';

/** Every saved course, to look after or play. `onPick` is null while a round is going, since only one can. */
export function CoursesScreen({ onPick, onLook, onDraw }: { onPick: Pick | null; onLook: (courseId: string) => void; onDraw: (courseId: string) => void }) {
  return (
    <TabScreen title="Courses">
      <CoursePicker onPick={onPick} onLook={onLook} onDraw={onDraw} />
    </TabScreen>
  );
}
