import type Anthropic from '@anthropic-ai/sdk';
import type { Club, Round } from '../types';
import { clubStats, gameStats, roundDetail } from './gameData';

// Read-only on purpose: Claude can look things up but has no way to change saved data.

export interface GameData {
  rounds: Round[];
  clubs: Club[];
  /** What the Stats screen says about strokes lost, big numbers and his goal. */
  insights?: () => object;
}

const noInput = { type: 'object' as const, properties: {}, additionalProperties: false };

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'get_game_stats',
    description:
      'Handicap estimate, trend, and scoring, fairway, green, putting and penalty statistics across all finished rounds, the last twenty and the last five, plus a list of recent rounds with their roundId. Start here for questions about trends, a past round, or what to improve.',
    input_schema: noInput,
  },
  {
    name: 'get_club_stats',
    description:
      'For each club: the carry the golfer entered, and distances measured from tracked shots with how many shots they rest on.',
    input_schema: noInput,
  },
  {
    name: 'get_round',
    description:
      'One round hole by hole: score, putts, fairway, penalties, and each tracked shot. Get the roundId from get_game_stats.',
    input_schema: {
      type: 'object',
      properties: { roundId: { type: 'string' } },
      required: ['roundId'],
      additionalProperties: false,
    },
  },
];

export function runTool(name: string, input: unknown, data: GameData): { content: string; isError: boolean } {
  const ok = (value: unknown) => ({ content: JSON.stringify(value), isError: false });
  const fail = (message: string) => ({ content: message, isError: true });
  switch (name) {
    case 'get_game_stats':
      return ok({ ...gameStats(data.rounds), ...data.insights?.() });
    case 'get_club_stats':
      return ok(clubStats(data.clubs, data.rounds));
    case 'get_round': {
      const id = (input as { roundId?: unknown } | null)?.roundId;
      const round = data.rounds.find((r) => r.id === id);
      return round
        ? ok(roundDetail(round, data.clubs))
        : fail('No round has that roundId. Use get_game_stats to list them.');
    }
    default:
      return fail(`There is no tool called ${name}.`);
  }
}
