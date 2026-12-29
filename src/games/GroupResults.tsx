import { useState } from 'react';
import { changeNotes, getNotes } from '../course/notes';
import { getCourse } from '../course/saved';
import { store } from '../storage/store';
import type { Group, Round } from '../types';
import { cardOf, changeGroup, describeMatch, ME, missingScores, readHandicaps, results, totalText, usesStrokes, withHandicaps, type Results } from './games';
import { GroupForm } from './GroupForm';
import { lastGroup } from './last';
import './games.css';

/** Always changes the latest saved round, because a GPS reading can arrive while he types. */
const update = (id: string, change: (latest: Round) => Round) => {
  const latest = store.get('rounds', id);
  if (latest) void store.put('rounds', id, change(latest));
};

const listOf = (words: (string | number)[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** Totals for the group and where each side game stands. Shows nothing when he is playing alone. */
export function GroupResults({ round }: { round: Round }) {
  const [editing, setEditing] = useState(false);
  const [handicaps, setHandicaps] = useState(false);
  const { group } = round;
  if (!group?.players.length) return null;
  if (editing) return <GroupEditor round={round} start={group} onClose={() => setEditing(false)} />;
  const games = group.games.length ? results(round) : {};
  const missing = group.games.length ? missingScores(round) : [];
  return (
    <section className="group results" aria-label="Group">
      <h3>Group</h3>
      <Line name="You" value={totalText(round)} />
      {group.players.map((p) => (
        <Line key={p.id} name={p.name} value={totalText(cardOf(round, p.id))} />
      ))}
      {games && <Games games={games} />}
      {(!games || handicaps) && <HandicapForm round={round} needed={!games} onDone={() => setHandicaps(false)} />}
      {games && missing.length > 0 && (
        <div className="notice">
          {missing.map(({ golfer, holes }) => (
            <p key={golfer.id}>
              {golfer.id === ME ? 'You have' : `${golfer.name} has`} no score on {holes.length === 1 ? 'hole' : 'holes'} {listOf(holes)}.
            </p>
          ))}
          <p>For a hole someone gave up on, enter the most they could have made.</p>
        </div>
      )}
      <button className="btn" onClick={() => setEditing(true)}>
        Change group or games
      </button>
      {games && !handicaps && usesStrokes(group) && (
        <button className="btn" onClick={() => setHandicaps(true)}>
          Change hole handicaps
        </button>
      )}
    </section>
  );
}

const Line = ({ name, value }: { name: string; value: string }) => (
  <p className="row result">
    <span className="grow">{name}</span>
    <b>{value}</b>
  </p>
);

function Games({ games: { skins, match, nassau } }: { games: Results }) {
  return (
    <>
      {skins && (
        <>
          <h3>
            Skins
            {skins.through !== null && !skins.over && <small>through hole {skins.through}</small>}
          </h3>
          {skins.through === null ? (
            <p className="muted">Not started</p>
          ) : (
            skins.won.map(({ golfer, skins: won }) => <Line key={golfer.id} name={golfer.name} value={String(won)} />)
          )}
          {skins.carried > 0 && (
            <p className="muted">
              {skins.carried} {skins.carried === 1 ? 'skin' : 'skins'} {skins.over ? 'tied, so nobody won' : 'carried to the next hole'}
            </p>
          )}
        </>
      )}
      {match && (
        <>
          <h3>Match play</h3>
          {match.map(({ friend, match: m }) => (
            <Line key={friend.id} name={`You and ${friend.name}`} value={describeMatch(m, friend.name)} />
          ))}
        </>
      )}
      {nassau?.map(({ friend, nassau: { front, back, overall } }) => (
        <div key={friend.id} className="group">
          <h3>Nassau with {friend.name}</h3>
          <Line name="Front 9" value={describeMatch(front, friend.name)} />
          <Line name="Back 9" value={describeMatch(back, friend.name)} />
          <Line name="All 18" value={describeMatch(overall, friend.name)} />
        </div>
      ))}
      {nassau === null && <p className="notice">A Nassau needs all 18 holes, so it isn't scored in this round.</p>}
    </>
  );
}

function GroupEditor({ round, start, onClose }: { round: Round; start: Group; onClose: () => void }) {
  const [draft, setDraft] = useState(start);
  const scores = round.group?.scores ?? {};
  const losing = (round.group?.players ?? []).filter(
    (p) => Object.keys(scores[p.id] ?? {}).length > 0 && !draft.players.some((d) => d.id === p.id),
  );
  return (
    <section className="group results" aria-label="Change group">
      <h3>Group and side games</h3>
      <GroupForm group={draft} onChange={setDraft} />
      {losing.length > 0 && <p className="notice">Saving deletes the scores of {listOf(losing.map((p) => p.name))} in this round.</p>}
      <div className="row">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn primary"
          onClick={() => {
            update(round.id, (r) => changeGroup(r, draft));
            onClose();
          }}
        >
          Save group
        </button>
      </div>
    </section>
  );
}

/** For a round he started alone, or from a page that doesn't ask who is playing. */
export function AddGroup({ round }: { round: Round }) {
  const [start, setStart] = useState<Group | null>(null);
  if (round.group?.players.length) return null;
  if (start) return <GroupEditor round={round} start={start} onClose={() => setStart(null)} />;
  return (
    <button className="btn item opens" onClick={() => setStart(lastGroup())}>
      <span className="grow">
        Add friends' scores
        <small>And skins, match play or a Nassau</small>
      </span>
    </button>
  );
}

/** Strokes go on the hardest holes, which only the card can say when the map doesn't. */
function HandicapForm({ round, needed, onDone }: { round: Round; needed: boolean; onDone: () => void }) {
  const holes = [...round.holes].sort((a, b) => a.number - b.number);
  const [typed, setTyped] = useState(() => holes.map((h) => String(h.strokeIndex ?? '')));
  const [problem, setProblem] = useState<string | null>(null);
  const guessed = round.courseId ? holes.filter((h) => knownPar(round, h.number) === null) : [];
  const save = () => {
    const read = readHandicaps(holes, typed);
    if ('problem' in read) return setProblem(read.problem);
    const at = new Map(read.holes.map((h) => [h.number, h.strokeIndex]));
    update(round.id, (r) => ({ ...r, holes: r.holes.map((h) => ({ ...h, strokeIndex: at.get(h.number) })) }));
    if (round.courseId) changeNotes(round.courseId, round.courseName, (n) => withHandicaps(n, read.holes, (hole) => knownPar(round, hole)));
    onDone();
  };
  return (
    <>
      {needed && (
        <p className="notice">
          Side games need the handicap of each hole to know where the strokes go, and this course doesn't have them all.
        </p>
      )}
      <p className="muted">They're on the paper scorecard, from 1 to 18.</p>
      {guessed.length > 0 && (
        <p className="muted">
          The map doesn't give the par of {guessed.length === 1 ? 'hole' : 'holes'} {listOf(guessed.map((h) => h.number))}. Handicaps
          there are kept for this round only, until you confirm the pars under Courses.
        </p>
      )}
      <div className="handicaps">
        {holes.map((h, i) => (
          <label key={h.number}>
            Hole {h.number}
            <input
              inputMode="numeric"
              maxLength={2}
              aria-label={`Hole ${h.number} handicap`}
              value={typed[i]}
              onChange={(e) => {
                setProblem(null);
                setTyped(typed.map((t, j) => (j === i ? e.target.value : t)));
              }}
            />
          </label>
        ))}
      </div>
      {problem && <p className="notice">{problem}</p>}
      <button className="btn" onClick={save}>
        Save hole handicaps
      </button>
    </>
  );
}

/** The par the course is known to have, whatever it was when the round began. Null when it is a guess. */
function knownPar(round: Round, hole: number): number | null {
  const id = round.courseId;
  if (!id) return null;
  const noted = getNotes(id)?.holes.find((h) => h.number === hole)?.par;
  const mapped = getCourse(id)?.holes.find((h) => h.number === hole);
  return noted ?? (mapped?.parKnown ? mapped.par : null);
}
