import { describe, expect, it } from 'vitest';
import { project, unproject } from './projection';
import { ORIGIN } from './test-fixtures';

describe('EPSG:32647 local projection', () => {
  it('maps the site origin to local zero and round-trips lon/lat', () => {
    const originPoint = project(ORIGIN, ORIGIN);
    expect(originPoint.x).toBeCloseTo(0, 9);
    expect(originPoint.y).toBeCloseTo(0, 9);

    const lonLat = [100.51234, 13.76123] as const;
    const local = project(lonLat, ORIGIN);
    const roundTrip = unproject(local, ORIGIN);
    expect(roundTrip[0]).toBeCloseTo(lonLat[0], 10);
    expect(roundTrip[1]).toBeCloseTo(lonLat[1], 10);
  });

  it('produces metre local coordinates, not degrees', () => {
    const local = project([100.501, 13.751], ORIGIN);
    expect(Math.hypot(local.x, local.y)).toBeGreaterThan(50);
    expect(Math.hypot(local.x, local.y)).toBeLessThan(250);
  });

  it('unprojects local metre coordinates back to the origin', () => {
    const lonLat = unproject({ x: 0, y: 0 }, ORIGIN);
    expect(lonLat[0]).toBeCloseTo(ORIGIN[0], 12);
    expect(lonLat[1]).toBeCloseTo(ORIGIN[1], 12);
  });

  it('rejects non-finite local points', () => {
    expect(() => unproject({ x: Number.NaN, y: 0 }, ORIGIN)).toThrow(/finite/i);
  });
});