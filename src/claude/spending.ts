import type Anthropic from '@anthropic-ai/sdk';

// US dollars per million tokens for claude-opus-5-6, from
// https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-28).
// This is the phone's own estimate. The Claude Console has the real bill.
const PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 };

export const DEFAULT_MONTHLY_LIMIT = 10;

export interface Spending {
  /** Local calendar month, such as "2026-12". */
  month: string;
  dollars: number;
  monthlyLimit: number;
}

type Usage = Pick<
  Anthropic.Beta.BetaUsage,
  'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'
>;

export function costOf(usage: Usage): number {
  return (
    (usage.input_tokens * PRICE.input +
      usage.output_tokens * PRICE.output +
      (usage.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
      (usage.cache_read_input_tokens ?? 0) * PRICE.cacheRead) /
    1_000_000
  );
}

export function monthOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Carries the limit forward and starts from zero when a new month begins. */
export function spendingNow(saved: Partial<Spending> | null | undefined, now: number): Spending {
  const month = monthOf(now);
  return {
    month,
    dollars: saved?.month === month ? (saved.dollars ?? 0) : 0,
    monthlyLimit: saved?.monthlyLimit ?? DEFAULT_MONTHLY_LIMIT,
  };
}

export const overLimit = (s: Spending) => s.dollars >= s.monthlyLimit;
