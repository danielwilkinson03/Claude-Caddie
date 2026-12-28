import { describe, expect, it } from 'vitest';
import { biggestGap, type ClubDistance } from './clubs';

const at = (name: string, yards: number): ClubDistance => ({
  club: { id: name, name, carryYards: yards, order: 0 }, yards, shots: null,
});

describe('biggest gap', () => {
  it('compares clubs by distance, whatever order they are in', () => {
    const gap = biggestGap([at('Short', 100), at('Long', 200), at('Middle', 130)]);
    expect(gap).toMatchObject({ yards: 70, longer: { name: 'Long' }, shorter: { name: 'Middle' } });
  });
  it('says nothing from one or two distances', () => {
    expect(biggestGap([])).toBeNull();
    expect(biggestGap([at('Long', 200), at('Short', 100)])).toBeNull();
  });
});
