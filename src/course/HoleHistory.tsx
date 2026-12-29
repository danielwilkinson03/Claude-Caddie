import { useCallback, useMemo, useState } from 'react';
import type { PlayedHole } from '../stats/stats';
import { useList } from '../storage/store';
import { Sheet } from '../ui/Sheet';
import { Tile } from '../ui/Tile';
import { averageOf, greensHit, holeHistory, MIN_PLAYS, usualTrouble } from './history';

/** Looks up his record on any hole of a course. */
export function useCourseHistory(courseId: string): (hole: number) => PlayedHole[] {
  const rounds = useList('rounds');
  const found = useMemo(() => ({ courseId, rounds, holes: new Map<number, PlayedHole[]>() }), [courseId, rounds]);
  return useCallback(
    (hole) => {
      const played = found.holes.get(hole) ?? holeHistory(found.courseId, hole, found.rounds);
      found.holes.set(hole, played);
      return played;
    },
    [found],
  );
}

const SHOWN = 10;

/** His record on a hole in one line, which opens the rest of it. */
export function HoleHistoryButton({ courseId, hole }: { courseId: string; hole: number }) {
  const [open, setOpen] = useState(false);
  const played = useCourseHistory(courseId)(hole);
  if (!played.length) return null;
  const average = averageOf(played).toFixed(1);
  const best = Math.min(...played.map((h) => h.strokes));
  const trouble = usualTrouble(played);
  const greens = greensHit(played);
  return (
    <>
      <button className="btn pv-history" onClick={() => setOpen(true)}>
        Average {average} · best {best}
      </button>
      {open && (
        <Sheet title={`Your hole ${hole}`} onClose={() => setOpen(false)}>
          <div className="tiles">
            <Tile label="Average" value={average} />
            <Tile label="Best" value={best} />
            <Tile label="Played" value={played.length} />
            <Tile label="Greens hit" value={greens.of ? `${greens.hit}/${greens.of}` : null} />
          </div>
          <h3>Usual trouble</h3>
          {trouble.length > 0 ? (
            <ul className="list">
              {trouble.map((t) => (
                <li key={t.what}>
                  <b>{t.what}</b>, {t.times} of {t.of} times
                </li>
              ))}
            </ul>
          ) : (
            <p>{played.length < MIN_PLAYS ? `Play it ${MIN_PLAYS} times to see a pattern.` : 'Nothing goes wrong here often, from what you recorded.'}</p>
          )}
          <h3>{played.length > SHOWN ? `Last ${SHOWN} scores` : 'Your scores'}, newest first</h3>
          <p>{played.slice(0, SHOWN).map((h) => h.strokes).join(', ')}</p>
        </Sheet>
      )}
    </>
  );
}
