import { describe, expect, it } from 'vitest';
import { at, box, testContext, testRoad } from './test-fixtures';
import { electFrontage, frontageOptions, toRoadInput } from './road-choice';

const plot = box(0, 0, 2, 2);
const eastWest = (y: number) => [at(-5, y), at(10, y)];

/** About 5 m from the boundary. */
const nearResidential = testRoad('way/res', 'residential', eastWest(-0.5));
/** About 12 m from the boundary, inside the abutting tolerance. */
const nearPrimary = testRoad('way/primary', 'primary', eastWest(-1.2));
/** About 50 m from the boundary, outside the abutting tolerance. */
const farPrimary = testRoad('way/far-primary', 'primary', eastWest(-5));
const service = testRoad('way/service', 'service', eastWest(-0.2));
const gated = testRoad('way/gated', 'residential', eastWest(-0.4), { access: 'private' });

describe('frontageOptions', () => {
  it('elects the larger road class among roads that abut the boundary', () => {
    const options = frontageOptions(testContext([], [nearResidential, nearPrimary]), plot);
    expect(options.map(option => option.roadId)).toEqual(['way/primary', 'way/res']);
    expect(electFrontage(options)?.roadId).toBe('way/primary');
    expect(options.every(option => option.abuts)).toBe(true);
  });

  it('does not elect a larger road that is too far to abut', () => {
    const options = frontageOptions(testContext([], [nearResidential, farPrimary]), plot);
    expect(electFrontage(options)?.roadId).toBe('way/res');
    expect(options[1]?.abuts).toBe(false);
  });

  it('measures the gap from the boundary to the centreline in metres', () => {
    const options = frontageOptions(testContext([], [nearResidential, nearPrimary]), plot);
    expect(options.find(o => o.roadId === 'way/res')?.gapM).toBeCloseTo(5, 0);
    expect(options.find(o => o.roadId === 'way/primary')?.gapM).toBeCloseTo(12, 0);
  });

  it('never offers a service road or a road tagged private', () => {
    const options = frontageOptions(testContext([], [service, gated, nearResidential]), plot);
    expect(options.map(option => option.roadId)).toEqual(['way/res']);
  });

  it('orders equal candidates by road id so the election is deterministic', () => {
    const b = testRoad('way/b-res', 'residential', eastWest(-0.5));
    const a = testRoad('way/a-res', 'residential', eastWest(-0.5));
    expect(frontageOptions(testContext([], [b, a]), plot)[0]?.roadId).toBe('way/a-res');
  });

  it('reports the nearest segment of the elected centreline', () => {
    const bent = testRoad('way/bent', 'primary', [at(-5, -8), at(0, -0.5), at(10, -0.5)]);
    const elected = electFrontage(frontageOptions(testContext([], [bent]), plot));
    expect(elected?.a).toEqual(at(0, -0.5));
    expect(elected?.b).toEqual(at(10, -0.5));
  });

  it('returns nothing for a boundary that is not a polygon', () => {
    expect(frontageOptions(testContext([], [nearResidential]), [at(0, 0), at(1, 1)])).toEqual([]);
  });

  it('returns nothing when no candidate road is mapped', () => {
    const options = frontageOptions(testContext([], [service]), plot);
    expect(options).toEqual([]);
    expect(electFrontage(options)).toBeNull();
  });
});

describe('toRoadInput', () => {
  it('seeds the reserve from display width and keeps the reserve assumed', () => {
    const elected = electFrontage(frontageOptions(testContext([], [nearResidential]), plot))!;
    const road = toRoadInput(elected);
    expect(road.widthM).toBe(12);
    expect(road.evidence).toBe('assumed');
    expect(road.name).toBe('residential way/res');
  });

  it('keeps a confirmed reserve width when one is supplied', () => {
    const elected = electFrontage(frontageOptions(testContext([], [nearResidential]), plot))!;
    expect(toRoadInput(elected, 30).widthM).toBe(30);
  });
});
