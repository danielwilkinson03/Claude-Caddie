import { useEffect, useMemo, useState } from 'react';
import { useCourse, usePropertyHoles } from '../course/saved';
import { useSettings } from '../settings';
import type { GpsFix, Round } from '../types';
import { follow, groundFor, newWalk, teeTime, verdict, type Walk } from './nextHole';
import { neighbour } from './round';

/** Kept outside the screen, so looking at Claude mid-round forgets nothing. */
let kept: Walk | null = null;

/** Watches for him reaching the next tee. */
export function useNextHole(round: Round, fix: GpsFix | null) {
  const { nextHoleByItself: on } = useSettings();
  const course = useCourse(round.courseId);
  const all = usePropertyHoles(round.courseId ?? '');
  const hole = round.currentHole;
  const next = neighbour(round, 1);
  const ground = useMemo(() => (on ? groundFor(course, hole, next, all) : null), [on, course, hole, next, all]);
  const [, redraw] = useState(0);
  const walk = kept?.roundId === round.id && kept.hole === hole ? kept : newWalk(round.id, hole);
  const keep = (to: Walk) => {
    kept = to;
    redraw((n) => n + 1);
  };
  useEffect(() => {
    if (!ground) return;
    const after = follow(walk, fix, ground, round);
    if (after !== walk) keep(after);
  });
  return {
    next,
    verdict: ground ? verdict(walk, ground, round) : ('stay' as const),
    teeTime: teeTime(walk),
    /** He picked this hole himself, or said he isn't on the next one yet. */
    choose: (chosen: number) => keep(newWalk(round.id, chosen, true)),
  };
}
