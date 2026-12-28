import { expect, it } from 'vitest';
import { costOf, overLimit, spendingNow } from './spending';

it('prices each kind of token', () => {
  const million = 1_000_000;
  expect(
    costOf({
      input_tokens: million,
      output_tokens: million,
      cache_creation_input_tokens: million,
      cache_read_input_tokens: million,
    }),
  ).toBeCloseTo(29.2);
});

it('starts again each month and keeps the limit', () => {
  const june = new Date(2026, 5, 30).getTime();
  const saved = { month: '2026-06', dollars: 5, monthlyLimit: 5 };
  expect(overLimit(spendingNow(saved, june))).toBe(true);
  expect(spendingNow(saved, new Date(2026, 6, 1).getTime())).toEqual({ month: '2026-07', dollars: 0, monthlyLimit: 5 });
  expect(spendingNow(null, june)).toEqual({ month: '2026-06', dollars: 0, monthlyLimit: 10 });
});
