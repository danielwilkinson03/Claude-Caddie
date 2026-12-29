import { useState } from 'react';
import { overview, signed } from '../stats/stats';
import { store, useList } from '../storage/store';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { Tile } from '../ui/Tile';
import type { Pick } from './CoursePicker';
import { changeNotes, isOwn, playingOrder, readTee, teeFor } from './notes';
import type { Part } from './notes';
import { canPlace, rememberPar } from './saved';
import type { Playable } from './saved';

const PARTS: [Part, string][] = [
  ['all', 'All 18'],
  ['front', 'Front 9'],
  ['back', 'Back 9'],
];

/** Everything about a course that isn't needed to simply tap Play. */
export function CourseOptions({ item, onPick, onLook, onDraw, onClose }: {
  item: Playable;
  onPick: Pick | null;
  onLook?: (courseId: string) => void;
  onDraw: (courseId: string) => void;
  onClose: () => void;
}) {
  const { course, mapped, notes, parsGuessed } = item;
  const count = course.holes.length;
  const rounds = useList('rounds');
  // Removing it would take away the greens he marked while he still needs them.
  const playing = rounds.some((r) => r.courseId === course.id && r.finishedAt === null);
  const history = overview(rounds.filter((r) => r.courseId === course.id && r.finishedAt !== null));
  const [part, setPart] = useState<Part>('all');
  const [start, setStart] = useState<number | null>(null);
  const [open, setOpen] = useState<'start' | 'tee' | 'pars' | 'remove' | null>(null);
  const toggle = (which: typeof open) => setOpen(open === which ? null : which);

  const available = playingOrder(course.holes, part);
  const holes = playingOrder(course.holes, part, start ?? undefined);
  const first = holes[0]!.number;
  const total = course.holes.reduce((s, h) => s + h.par, 0);
  const tee = notes?.tee;
  const teeText = tee && `${tee.rating.toFixed(1)} / ${tee.slope}`;

  return (
    <Sheet title={course.name} onClose={onClose}>
      {history.rounds > 0 && (
        <div className="tiles">
          <Tile label="Rounds here" value={history.rounds} />
          <Tile label="Avg over par" value={history.averageToParPer18Holes === null ? null : signed(history.averageToParPer18Holes)} />
          <Tile label="Best 18" value={history.best18} />
        </div>
      )}
      {onLook && mapped && (
        <button className="btn with-icon" onClick={() => onLook(course.id)}>
          <Icon name="courses" />
          Look at the holes
        </button>
      )}
      {mapped && canPlace(course.id) && (
        <button className="btn" onClick={() => onDraw(course.id)}>
          Set up holes on the photo
        </button>
      )}
      {onPick ? (
        <>
          {count === 18 && (
            <div className="row" role="group" aria-label="Holes to play">
              {PARTS.map(([value, label]) => (
                <button
                  key={value}
                  className={`btn ${part === value ? 'on' : ''}`}
                  aria-pressed={part === value}
                  onClick={() => {
                    setPart(value);
                    setStart(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <button className="btn item opens" aria-expanded={open === 'start'} onClick={() => toggle('start')}>
            <span className="grow">Start on hole {first}</span>
            <span>Change</span>
          </button>
          {open === 'start' && (
            <div className="card-grid" role="group" aria-label="First hole">
              {available.map((h) => (
                <button
                  key={h.number}
                  className={`card-hole ${h.number === first ? 'on' : ''}`}
                  aria-label={`Start on ${h.number}`}
                  onClick={() => {
                    setStart(h.number);
                    setOpen(null);
                  }}
                >
                  <b>{h.number}</b>
                </button>
              ))}
            </div>
          )}
          <button className="btn primary" onClick={() => onPick({ ...course, holes }, teeFor(notes, count, holes.length))}>
            Play {holes.length} holes
          </button>
        </>
      ) : (
        <p className="notice">Finish the round you have going before you start another.</p>
      )}

      <button className="btn item opens" aria-expanded={open === 'tee'} onClick={() => toggle('tee')}>
        <span className="grow">
          Course and slope rating
          <small>{!teeText
              ? 'Not entered. A handicap needs them.'
              : teeFor(notes, count, count)
                ? teeText
                : `${teeText} is for ${tee.nineHoles ? 9 : 18} holes, so it isn't used. Enter the one for ${count}.`}</small>
        </span>
      </button>
      {open === 'tee' && (
        <TeeForm
          holes={count}
          rating={tee ? String(tee.rating) : ''}
          slope={tee ? String(tee.slope) : ''}
          onSave={(next) => {
            changeNotes(course.id, course.name, (n) => ({ ...n, tee: next }));
            setOpen(null);
          }}
        />
      )}

      <button className="btn item opens" aria-expanded={open === 'pars'} onClick={() => toggle('pars')}>
        <span className="grow">
          Pars
          <small>
            Par {total}
            {parsGuessed && ', with some guesses'}
          </small>
        </span>
      </button>
      {open === 'pars' && (
        <>
          <p className="muted">Tap a hole to change its par.</p>
          <div className="card-grid">
            {course.holes.map((h) => (
              <button
                key={h.number}
                className="card-hole"
                aria-label={`Hole ${h.number}, par ${h.par}`}
                onClick={() => rememberPar(course.id, course.name, h.number, h.par >= 5 ? 3 : h.par + 1)}
              >
                <small>
                  <span>{h.number}</span>
                </small>
                <b>{h.par}</b>
              </button>
            ))}
          </div>
          {parsGuessed && (
            <button className="btn" onClick={() => course.holes.forEach((h) => rememberPar(course.id, course.name, h.number, h.par))}>
              These pars are right
            </button>
          )}
        </>
      )}

      {isOwn(course.id) && !playing && (
        <button
          className="btn quiet danger"
          onClick={() => {
            if (open !== 'remove') return setOpen('remove');
            void store.delete('courseNotes', course.id);
            onClose();
          }}
        >
          {open === 'remove' ? 'Tap again to remove it. Your rounds stay.' : 'Remove this course'}
        </button>
      )}
    </Sheet>
  );
}

/** Asks for a course and slope rating. `holes` is how many the course has, 9 or 18. */
export function TeeForm({ holes, onSave, ...saved }: {
  holes: number;
  rating: string;
  slope: string;
  onSave: (tee: Extract<ReturnType<typeof readTee>, { tee: unknown }>['tee']) => void;
}) {
  const [rating, setRating] = useState(saved.rating);
  const [slope, setSlope] = useState(saved.slope);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="cp"
      onChange={() => setProblem(null)}
      onSubmit={(e) => {
        e.preventDefault();
        const read = readTee(rating, slope, holes);
        if ('problem' in read) setProblem(read.problem);
        else onSave(read.tee);
      }}
    >
      <p className="muted">They're on the scorecard, next to the tees you play.{holes === 18 && ' They count only when you play all 18.'}</p>
      <div className="row">
        <label className="grow">
          Rating
          <input inputMode="decimal" maxLength={5} placeholder={holes === 9 ? '35.7' : '71.4'} value={rating} onChange={(e) => setRating(e.target.value)} />
        </label>
        <label className="grow">
          Slope
          <input inputMode="numeric" maxLength={3} placeholder="128" value={slope} onChange={(e) => setSlope(e.target.value)} />
        </label>
      </div>
      {problem && <p className="notice">{problem}</p>}
      <button className="btn">Save rating</button>
    </form>
  );
}
