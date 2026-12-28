import { useMemo } from 'react';
import { bestFirst, overview, signed } from '../stats/stats';
import { useList } from '../storage/store';
import type { Round } from '../types';
import { Choice } from '../ui/Choice';
import { useRemembered } from '../ui/remember';
import { TabScreen } from '../ui/Screen';
import { Tile } from '../ui/Tile';
import { activeRound } from './round';
import { RoundRow } from './RoundRow';

const monthOf = (round: Round) =>
  new Date(round.startedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

export function HistoryScreen({ onOpen }: { onOpen: (roundId: string) => void }) {
  const all = useList('rounds');
  const [wanted, setCourse] = useRemembered('rounds course', '');
  const [order, setOrder] = useRemembered<'newest' | 'best'>('rounds order', 'newest');
  // The round in progress has its own bar above the tabs. Any other unfinished one, such as from a backup, is listed here.
  const active = activeRound(all);
  const rounds = useMemo(() => all.filter((r) => r !== active).sort((a, b) => b.startedAt - a.startedAt), [all, active]);
  const courses = [...new Set(rounds.map((r) => r.courseName))].sort((a, b) => a.localeCompare(b));
  const course = courses.includes(wanted) ? wanted : '';
  const shown = course ? rounds.filter((r) => r.courseName === course) : rounds;
  const groups =
    order === 'best' ? [{ title: 'Fewest over par first', rounds: bestFirst(shown) }] : byMonth(shown);
  const sum = overview(shown);

  return (
    <TabScreen title="Rounds">
      {rounds.length === 0 && <p>Finished rounds appear here.</p>}
      {rounds.length > 1 && (
        <>
          {courses.length > 1 && (
            <select aria-label="Course" value={course} onChange={(e) => setCourse(e.target.value)}>
              <option value="">All courses</option>
              {courses.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
          <div className="tiles">
            <Tile label="Rounds" value={sum.rounds} />
            <Tile label="Avg over par" value={sum.averageToParPer18Holes === null ? null : signed(sum.averageToParPer18Holes)} />
            <Tile label="Best 18" value={sum.best18} />
          </div>
          <Choice
            label="Order"
            options={[['newest', 'Newest'], ['best', 'Best']] as const}
            value={order}
            onChange={setOrder}
          />
        </>
      )}
      {groups.map(({ title, rounds }) => (
        <section key={title} className="group">
          <h2>{title}</h2>
          <ul className="list">
            {rounds.map((round) => (
              <li key={round.id}>
                <RoundRow round={round} onOpen={() => onOpen(round.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </TabScreen>
  );
}

function byMonth(rounds: Round[]) {
  const groups: { title: string; rounds: Round[] }[] = [];
  for (const round of rounds) {
    const title = monthOf(round);
    if (groups.at(-1)?.title !== title) groups.push({ title, rounds: [] });
    groups.at(-1)!.rounds.push(round);
  }
  return groups;
}
