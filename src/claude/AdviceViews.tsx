import { useEffect, useState } from 'react';
import { getCourse } from '../course/saved';
import { getNotes } from '../course/notes';
import { store, useList } from '../storage/store';
import type { Advice } from '../types';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { adviceFor, ideasFrom, lostDistance, removeAdvice, replacedBy, type Suggestion } from './advice';
import { AnswerText } from './AnswerText';
import { chooseCourse } from './coursePlan';
import { useLink } from './link';
import { gamePlanQuestion } from './prompt';
import { showChat } from './session';
import { answer, checkSuggestions, useSuggestions } from './suggestions';
import { Unsent, useAsk } from './useAsk';
import './claude.css';

const FROM_THE_TEE = 'Distances are from the tee, as the map had it when Claude wrote this. Wind and hills are not included. What a club leaves is an estimate from your usual distances.';

const nameOf = (courseId: string) =>
  getCourse(courseId)?.name ??
  getNotes(courseId)?.name ??
  store.list('rounds').find((r) => r.courseId === courseId)?.courseName ??
  'A course not on this phone';

const titleOf = (a: Suggestion) =>
  a.kind === 'hole' ? `Hole ${a.hole}` : a.kind === 'focus' ? 'What to work on' : 'Practice idea';

const byHole = (a: Suggestion, b: Suggestion) =>
  (a.courseId ?? '').localeCompare(b.courseId ?? '') || (a.hole ?? 0) - (b.hole ?? 0);

/** Suggestions waiting for his answer. Nothing here is saved until he keeps it. */
export function Suggestions({ only = () => true }: { only?: (s: Suggestion) => boolean }) {
  const { connected } = useLink();
  const saved = useList('advice');
  const list = useSuggestions().filter(only).sort(byHole);
  useEffect(() => void checkSuggestions(), []);
  if (!connected || !list.length) return null;
  return (
    <section className="group" aria-label="Suggested by Claude">
      <h2>Claude suggests</h2>
      <p className="muted">Nothing is saved until you keep it.</p>
      {list.some((s) => s.kind === 'hole') && <p className="muted">{FROM_THE_TEE}</p>}
      {list.map((s, i) => (
        <article key={s.id} className="panel claude-advice">
          <h3>{titleOf(s)}</h3>
          {s.courseId !== null && s.courseId !== list[i - 1]?.courseId && <p className="muted">{nameOf(s.courseId)}</p>}
          <AnswerText text={s.text} />
          {lostDistance(s.text) && <p className="muted">The app took out a distance it couldn't confirm for this.</p>}
          {replacedBy(saved, s).length > 0 && (
            <p className="muted">Keeping this replaces the {s.kind === 'hole' ? 'plan you have for this hole' : 'one you have now'}.</p>
          )}
          <div className="row">
            <button className="btn primary" aria-label={`Keep: ${titleOf(s)}`} onClick={() => answer([s], true)}>
              Keep
            </button>
            <button className="btn" aria-label={`No thanks: ${titleOf(s)}`} onClick={() => answer([s], false)}>
              No thanks
            </button>
          </div>
        </article>
      ))}
      {list.length > 1 && (
        <div className="row">
          <button className="btn primary" onClick={() => answer(list, true)}>
            Keep all {list.length}
          </button>
          <button className="btn" onClick={() => answer(list, false)}>
            Refuse all
          </button>
        </div>
      )}
    </section>
  );
}

/** A line on the home screen while something is waiting for his answer. */
export function SuggestionsWaiting({ onOpen }: { onOpen: () => void }) {
  const { connected } = useLink();
  const count = useSuggestions().length;
  if (!connected || !count) return null;
  const open = () => {
    showChat(null); // An earlier paid chat would open in place of the suggestions.
    onOpen();
  };
  return (
    <button className="btn item claude-waiting" onClick={open}>
      <span className="grow">
        {count === 1 ? 'Claude has a suggestion' : `Claude has ${count} suggestions`}
        <small className="muted">Keep the ones you like</small>
      </span>
      <Icon name="next" />
    </button>
  );
}

function Remove({ advice, onDone }: { advice: Advice; onDone?: () => void }) {
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <button className="btn quiet" onClick={() => setSure(true)}>
        Remove
      </button>
    );
  return (
    <div className="row">
      <button
        className="btn danger"
        onClick={() => {
          removeAdvice(advice.id);
          onDone?.();
        }}
      >
        Remove it
      </button>
      <button className="btn" onClick={() => setSure(false)}>
        Cancel
      </button>
    </div>
  );
}

/** The focus and practice ideas he kept. */
export function SavedIdeas() {
  const ideas = ideasFrom(useList('advice'));
  if (!ideas.length) return null;
  return (
    <section className="group">
      <h2>Saved from Claude</h2>
      {ideas.map((a) => (
        <article key={a.id} className="panel claude-advice">
          <h3>{titleOf(a)}</h3>
          <AnswerText text={a.text} />
          <Remove advice={a} />
        </article>
      ))}
    </section>
  );
}

/** The plan he kept for the hole he is playing. */
export function PlanForThisHole({ courseId, hole }: { courseId: string | null; hole: number }) {
  const plan = adviceFor(useList('advice'), courseId, hole);
  if (!plan) return null;
  return (
    <section className="panel claude-advice">
      <h2>Your plan for hole {hole}</h2>
      <AnswerText text={plan.text} />
      <p className="muted">{FROM_THE_TEE}</p>
    </section>
  );
}

/** Opens the plan he kept for a hole, from the course preview. Shows nothing on a hole without one. */
export function HolePlanButton({ courseId, hole }: { courseId: string; hole: number }) {
  const plan = adviceFor(useList('advice'), courseId, hole);
  const [open, setOpen] = useState(false);
  if (!plan) return null;
  return (
    <>
      <button className="btn claude-plan-button" onClick={() => setOpen(true)}>
        Claude's plan for this hole
      </button>
      {open && (
        <Sheet title={`Plan for hole ${hole}`} onClose={() => setOpen(false)}>
          <div className="claude-advice">
            <AnswerText text={plan.text} />
            <p className="muted">
              Saved {new Date(plan.savedAt).toLocaleDateString()}. {FROM_THE_TEE}
            </p>
          </div>
          <Remove advice={plan} onDone={() => setOpen(false)} />
        </Sheet>
      )}
    </>
  );
}

/** Asks Claude for a plan for one course. */
export function GamePlanButton({ courseId, name }: { courseId: string; name: string }) {
  const { ask, waiting, unsent, connected, online, canAsk } = useAsk();
  const kept = useList('advice').filter((a) => a.kind === 'hole' && a.courseId === courseId).length;
  return (
    <>
      <button
        className="btn item"
        disabled={!canAsk}
        onClick={() => {
          chooseCourse(courseId);
          void ask(gamePlanQuestion(name));
        }}
      >
        <Icon name="ask" />
        <span className="grow">
          Game plan from Claude
          <small className="muted">
            {connected === false
              ? 'Connect Claude in Settings first'
              : !online
                ? 'Needs signal'
                : waiting
                  ? 'Sending this course to Claude...'
                  : kept
                    ? `You have a plan for ${kept} ${kept === 1 ? 'hole' : 'holes'}`
                    : 'Where to aim, what to hit and what to avoid'}
          </small>
        </span>
        <Icon name="next" />
      </button>
      <Unsent question={unsent} missing="Claude may not have this course yet." />
    </>
  );
}

/** The same, with what came back. */
export const GamePlan = (course: { courseId: string; name: string }) => (
  <>
    <GamePlanButton {...course} />
    <Suggestions only={(s) => s.courseId === course.courseId} />
  </>
);
