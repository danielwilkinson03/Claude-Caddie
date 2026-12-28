import { describe, expect, it } from 'vitest';
import { centroid, crossings, distanceMetres, distanceYards, nearestOnLine, pointInRing, projectionAt } from './geo';

describe('distance between two GPS points', () => {
  // Expected values are the published lengths of one arc-minute on the WGS84 earth shape.
  it('matches known lengths along a meridian', () => {
    expect(distanceMetres({ lat: -1 / 120, lon: 0 }, { lat: 1 / 120, lon: 0 })).toBeCloseTo(1842.9, 0);
    expect(distanceMetres({ lat: 45 - 1 / 120, lon: 0 }, { lat: 45 + 1 / 120, lon: 0 })).toBeCloseTo(1852.2, 0);
  });
  it('matches known lengths along a parallel', () => {
    expect(distanceMetres({ lat: 0, lon: 0 }, { lat: 0, lon: 1 / 60 })).toBeCloseTo(1855.3, 0);
    expect(distanceMetres({ lat: 45, lon: 0 }, { lat: 45, lon: 1 / 60 })).toBeCloseTo(1314.1, 0);
  });
  it('converts to yards and is the same both ways', () => {
    const a = { lat: 30, lon: -40 };
    const b = { lat: 30.002, lon: -40.001 };
    expect(distanceYards(a, b)).toBeCloseTo(distanceMetres(a, b) / 0.9144, 6);
    expect(distanceYards(a, b)).toBeCloseTo(distanceYards(b, a), 6);
    expect(distanceYards(a, a)).toBe(0);
  });
  it('works across the 180° line', () => {
    expect(distanceMetres({ lat: 0, lon: 179.9995 }, { lat: 0, lon: -179.9995 })).toBeCloseTo(111.3, 0);
  });
});

describe('shapes', () => {
  const square = [{ x: 0, y: 10 }, { x: 0, y: 20 }, { x: 10, y: 20 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  it('goes from GPS to flat and back', () => {
    const p = projectionAt({ lat: 30, lon: -40 });
    const back = p.toLatLon(p.toXY({ lat: 30.003, lon: -40.002 }));
    expect(back.lat).toBeCloseTo(30.003, 10);
    expect(back.lon).toBeCloseTo(-40.002, 10);
  });
  it('finds the middle, the inside and the edges', () => {
    expect(centroid(square)).toEqual({ x: 5, y: 15 });
    expect(pointInRing({ x: 5, y: 15 }, square)).toBe(true);
    expect(pointInRing({ x: 5, y: 25 }, square)).toBe(false);
    expect(crossings({ x: 5, y: 0 }, { x: 5, y: 15 }, square)).toEqual([10, 20]);
  });
  it('knows left from right along a line', () => {
    const line = [{ x: 0, y: 0 }, { x: 0, y: 100 }];
    expect(nearestOnLine({ x: -5, y: 40 }, line)).toEqual({ along: 40, away: 5, side: 'left' });
    expect(nearestOnLine({ x: 5, y: 40 }, line).side).toBe('right');
  });
});
