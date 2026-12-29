import { useState } from 'react';
import { usePlayable } from '../course/saved';
import { useDoc } from '../storage/store';
import { GamePlanButton, PlanForThisHole, SavedIdeas, Suggestions } from './AdviceViews';

/** Claude's advice for where he is: only this hole's while he plays, and everything else once he isn't. */
export function AdviceHere({ roundId, hole }: { roundId: string | null; hole: number | null }) {
  const round = useDoc('rounds', roundId);
  if (hole === null)
    return (
      <>
        <Suggestions />
        {roundId === null && <SavedIdeas />}
      </>
    );
  const courseId = round?.courseId ?? null;
  return (
    <>
      <Suggestions only={(s) => s.kind === 'hole' && s.courseId === courseId && s.hole === hole} />
      <PlanForThisHole courseId={courseId} hole={hole} />
    </>
  );
}

/** Picks one of his courses to plan. With only one, it is already picked. */
export function PlanACourse() {
  const courses = usePlayable().filter((p) => p.mapped).map((p) => p.course);
  const [picked, setPicked] = useState<string | null>(null);
  if (!courses.length) return null;
  const course = courses.length === 1 ? courses[0] : courses.find((c) => c.id === picked);
  return (
    <section className="group">
      <h2>Plan your next round</h2>
      {courses.length > 1 && (
        <select aria-label="Course to plan" value={picked ?? ''} onChange={(e) => setPicked(e.target.value || null)}>
          <option value="">Choose a course</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      {course && <GamePlanButton key={course.id} courseId={course.id} name={course.name} />}
    </section>
  );
}
