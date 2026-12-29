import { newId, store } from '../storage/store';
import type { Group } from '../types';
import { groupLike } from './games';

/** The people and games of the latest round played with others, so he needn't type them again. */
export const lastGroup = (): Group =>
  groupLike(
    [...store.list('rounds')].sort((a, b) => b.startedAt - a.startedAt).find((r) => r.group?.players.length)?.group,
    newId(),
  );
