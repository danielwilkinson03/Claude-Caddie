import { TabScreen } from '../ui/Screen';
import { CoursePicker } from './CoursePicker';
import type { Pick } from './CoursePicker';

/** Every saved course, to look after or play. `onPick` is null while a round is going, since only one can. */
export function CoursesScreen({ onPick, onLook }: { onPick: Pick | null; onLook: (courseId: string) => void }) {
  return (
    <TabScreen title="Courses">
      <CoursePicker onPick={onPick} onLook={onLook} />
    </TabScreen>
  );
}
