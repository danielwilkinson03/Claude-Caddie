import { useMemo } from 'react';
import { greenMiddle } from '../course/plan';
import type { Course, CourseHole } from '../course/osm';
import { useBackdrop } from '../course/photos';
import { Credit, Ground, pathOf, useSize } from '../course/picture';
import { fitHole } from '../course/view';
import type { LatLon, Shot } from '../types';
import { useBack } from '../ui/back';

/** A finished hole with its shots numbered, to tap where one was hit from. It never shows a distance. */
export function ShotMap({
  course, hole, line, mark, shots, onSpot, onCancel,
}: {
  course: Course;
  hole: CourseHole;
  line: LatLon[];
  mark: LatLon | null;
  shots: Shot[];
  onSpot: (spot: LatLon) => void;
  onCancel: () => void;
}) {
  useBack(onCancel);
  const [box, size] = useSize();
  const view = useMemo(() => {
    const ends = shots.flatMap((s) => [s.start, s.end]).filter((p) => p !== null);
    return fitHole(line, hole.green, null, size.w, size.h, ends, mark);
  }, [line, hole.green, shots, size.w, size.h, mark]);
  const backdrop = useBackdrop(view, size.w, size.h);
  const green = greenMiddle(hole, mark);
  const pin = green && view.toScreen(green);
  return (
    <div className={`hm-picture ${backdrop.shown ? 'photo' : ''}`} ref={box}>
      {size.w > 0 && size.h > 0 && (
        <svg
          width={size.w}
          height={size.h}
          role="img"
          aria-label={`Map of hole ${hole.number}. Tap where you hit the shot from.`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onSpot(view.toMap({ x: e.clientX - r.left, y: e.clientY - r.top }));
          }}
        >
          <Ground course={course} view={view} backdrop={backdrop} />
          <path className="hm-line" d={pathOf(view, line)} />
          {pin && <circle className="hm-pin" cx={pin.x} cy={pin.y} r={5} />}
          {shots.map((s, i) => {
            const p = s.start && view.toScreen(s.start);
            return (
              p && (
                <g key={s.id} className="pv-spot">
                  <circle cx={p.x} cy={p.y} r={13} />
                  <text x={p.x} y={p.y + 6}>
                    {i + 1}
                  </text>
                </g>
              )
            );
          })}
        </svg>
      )}
      <Credit backdrop={backdrop} />
    </div>
  );
}
