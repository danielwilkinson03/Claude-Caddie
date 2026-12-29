import { useEffect, useState } from 'react';
import { bagOf, clubDistance, isPutter, lengthsByClub } from '../clubs/clubs';
import type { ClubDistance } from '../clubs/clubs';
import { PRESSED } from '../round/screenOn';
import { useList } from '../storage/store';
import type { LatLon } from '../types';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { Switch } from '../ui/Switch';
import { FindGreen } from './FindGreen';
import { GreenSheet } from './GreenSheet';
import type { Course, CourseHole } from './osm';
import { pathOf } from './picture';
import { clubLines, spaced } from './tools';
import type { CourseView } from './view';

/** The clubs with a known distance. Works through every saved round, so call it only while a tool needs it. */
function useClubDistances(): ClubDistance[] {
  const clubs = useList('clubs');
  const rounds = useList('rounds');
  const lengths = lengthsByClub(rounds);
  return bagOf(clubs).filter((c) => !isPutter(c)).map((c) => clubDistance(c, lengths)).filter((d) => d !== null);
}

interface Props {
  roundId: string;
  course: Course | null;
  hole: CourseHole | undefined;
  number: number;
  /** Where he is, when that is good enough to measure from. */
  me: LatLon | null;
  /** How far off GPS could be in yards, or null when it is good. */
  roughYards: number | null;
  flag: LatLon | null;
  /** Middle of the green, from the map or his own mark. */
  middle: LatLon | null;
  lines: boolean;
  onLines: (on: boolean) => void;
}

/** One button on the map. Everything else stays out of sight until he taps it. */
export function MapTools(props: Props) {
  const [open, setOpen] = useState<'menu' | 'green' | 'find' | null>(null);
  const { course, hole, middle, flag } = props;
  const close = () => setOpen(null);
  // Marking a shot with the volume button asks for the club, which must not open on top of a tool.
  useEffect(() => {
    document.addEventListener(PRESSED, close);
    return () => document.removeEventListener(PRESSED, close);
  }, []);
  return (
    <>
      <button className="btn hm-tools" onClick={() => setOpen('menu')}>
        <Icon name="tools" />
        Tools
      </button>
      {open === 'menu' && <Menu {...props} onOpen={setOpen} onClose={close} />}
      {open === 'green' && course && hole?.green && <GreenSheet {...props} course={course} hole={hole} green={hole.green} onClose={close} />}
      {open === 'find' && middle && <FindGreen me={props.me} target={flag ?? middle} toFlag={!!flag} roughYards={props.roughYards} onClose={close} />}
    </>
  );
}

function Menu({ hole, middle, flag, lines, onLines, onOpen, onClose }: Props & { onOpen: (tool: 'green' | 'find') => void; onClose: () => void }) {
  const known = useClubDistances().length > 0;
  return (
    <Sheet title="Map tools" onClose={onClose}>
      {hole?.green ? (
        <button className="btn item opens" onClick={() => onOpen('green')}>
          <span className="grow">
            {flag ? 'Move the flag' : 'Set the flag'}
            <small className="muted">And see which way the green slopes</small>
          </span>
        </button>
      ) : (
        <NoTool name="Set the flag" why="This green's shape isn't on the map." />
      )}
      {middle ? (
        <button className="btn item opens" onClick={() => onOpen('find')}>
          <span className="grow">
            Point me to the green
            <small className="muted">For when you can't see it</small>
          </span>
        </button>
      ) : (
        <NoTool name="Point me to the green" why="This green isn't on the map." />
      )}
      {known && hole?.line ? (
        <Switch
          label="Club distances on the map"
          about="Your usual distances, without wind or hills. Where lines would be too close, only the longer club shows."
          on={lines}
          onChange={(on) => {
            onLines(on);
            onClose();
          }}
        />
      ) : (
        <NoTool
          name="Club distances on the map"
          why={known ? "This hole isn't on the map." : 'First enter how far you hit each club, in the Clubs menu.'}
        />
      )}
    </Sheet>
  );
}

const NoTool = ({ name, why }: { name: string; why: string }) => (
  <p className="hm-no-tool">
    {name}
    <small>{why}</small>
  </p>
);

/** Room for one label under another. */
const LABEL_PX = 19;

export function ClubLines({ me, line, green, view, width }: { me: LatLon; line: LatLon[]; green: LatLon | null; view: CourseView; width: number }) {
  const all = clubLines(me, line, green, useClubDistances());
  const end = (l: (typeof all)[number]) => view.toScreen(l.points.at(-1)!);
  return spaced(all, (l) => end(l).y, LABEL_PX).map((l) => {
    const p = end(l);
    const words = `${l.name} ${l.yards}`;
    // Beside the line where there is room, and otherwise over its end.
    const fits = p.x + 6 + words.length * 9 < width;
    return (
      <g key={`${l.name} ${l.yards}`} className="hm-club">
        <path className="edge" d={pathOf(view, l.points)} />
        <path d={pathOf(view, l.points)} />
        <text x={fits ? p.x + 5 : width - 5} y={p.y + 6} textAnchor={fits ? 'start' : 'end'}>
          {words}
        </text>
      </g>
    );
  });
}
