import { describe, expect, it } from 'vitest';
import type { Point2, ZonedPlanArea } from '@sitelens/domain';
import {
  ZONE_BOUNDARY_CAUTION_M,
  effectiveZoneNumbers,
  frameCheck,
  resolvePlotZone,
  strictestOf,
} from './zone-lookup';
import { ORIGIN, rectangle } from './test-fixtures';

function syntheticZone(overrides: Partial<ZonedPlanArea> & { outer: Point2[] }): ZonedPlanArea {
  const { outer, ...partial } = overrides;
  return {
    zoneCode: 'A',
    familyCode: 'A',
    useCode: 2000,
    rings: [{ outer, holes: [] }],
    farMax: 10,
    osrMinPercent: 3,
    maxHeightM: null,
    minLotSqW: null,
    frontSetbackM: null,
    sideSetbackM: null,
    backSetbackM: null,
    impliedMaxCoveragePct: 70,
    ...partial,
  };
}

const zoneA = syntheticZone({
  zoneCode: 'zone-a',
  outer: rectangle(100, 100, 0, 0),
  farMax: 10,
  osrMinPercent: 3,
  impliedMaxCoveragePct: 70,
});
const zoneB = syntheticZone({
  zoneCode: 'zone-b',
  outer: rectangle(100, 100, 100, 0),
  farMax: 4,
  osrMinPercent: 6,
  impliedMaxCoveragePct: 76,
});

const rulesWith = (areas: ZonedPlanArea[]) => ({
  ...minimalRules(),
  zoneDetermination: {
    method: 'official-plan' as const,
    sourceIds: ['synthetic:zone-service'],
    fallback: { zoneCode: 'F', farMax: 2, osrMinPercent: 9, absoluteHeightM: null },
  },
  zoneFrame: { origin: ORIGIN, bounds: { minX: 0, minY: 0, maxX: 200, maxY: 100 } },
  zoneAreas: areas,
});

function minimalRules() {
  return {
    id: 'synthetic-profile',
    version: '1',
    zoneCode: 'SYN',
    title: 'Synthetic',
    status: 'verified' as const,
    farMax: 10,
    osrMinPercent: 3,
    sideSetbackM: 1,
    absoluteHeightM: null,
    roadHeightSlope: 2,
    minimumOpenSpaceRatio: { condominium: 0, office: 0 },
    highRise: { thresholdM: 100, minimumRoadWidthM: 1, setbackM: 1 },
    sources: [{ id: 'synthetic:zone-service', title: 'synthetic', publisher: 'synthetic' }],
    scopeNotes: [],
  };
}

const plot = (points: Point2[]) => ({ outer: points, holes: [] });

describe('plot polygon zone resolution', () => {
  it('resolves a plot entirely inside one zone', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(40, 40, 10, 10)),
      plotAreaM2: 1600,
      rules: rulesWith([zoneA, zoneB]),
    });
    expect(resolution.kind).toBe('single');
    if (resolution.kind === 'single') {
      expect(resolution.zone.zoneCode).toBe('zone-a');
      expect(resolution.fraction).toBeGreaterThan(0.999);
    }
  });

  it('reports a plot straddling two zones instead of silently picking one', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(50, 80, 75, 10)),
      plotAreaM2: 4000,
      rules: rulesWith([zoneA, zoneB]),
    });
    expect(resolution.kind).toBe('straddling');
    if (resolution.kind === 'straddling') {
      const codes = resolution.overlaps.map((overlap) => overlap.zone.zoneCode).sort();
      expect(codes).toEqual(['zone-a', 'zone-b']);
      for (const overlap of resolution.overlaps) {
        expect(overlap.areaM2).toBeCloseTo(2000, 0);
      }
      expect(resolution.strictest.zoneCode).toBe('zone-b');
      expect(resolution.strictest.farMax).toBe(4);
    }
  });

  it('flags a plot near a zone edge inside the caution distance', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(10, 80, 88, 10)),
      plotAreaM2: 800,
      rules: rulesWith([zoneA, zoneB]),
    });
    expect(resolution.kind).toBe('single');
    if (resolution.kind === 'single') {
      expect(resolution.zone.zoneCode).toBe('zone-a');
      expect(resolution.nearBoundary).not.toBeNull();
      expect(resolution.nearBoundary?.toward).toBe('zone-b');
      expect(resolution.nearBoundary?.distanceM).toBeLessThanOrEqual(ZONE_BOUNDARY_CAUTION_M);
    }
  });

  it('does not flag a plot well away from any zone edge', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(20, 20, 30, 30)),
      plotAreaM2: 400,
      rules: rulesWith([zoneA, zoneB]),
    });
    expect(resolution.kind).toBe('single');
    if (resolution.kind === 'single') {
      expect(resolution.nearBoundary).toBeNull();
    }
  });

  it('returns zone unknown when no cached polygon covers the plot', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(20, 20, 300, 300)),
      plotAreaM2: 400,
      rules: rulesWith([zoneA, zoneB]),
    });
    expect(resolution.kind).toBe('unknown');
    if (resolution.kind === 'unknown') {
      expect(resolution.uncoveredFraction).toBeGreaterThan(0.999);
    }
  });

  it('treats a zone hole as uncovered ground, not as part of the zone', () => {
    const holed = syntheticZone({
      zoneCode: 'holed',
      outer: rectangle(100, 100, 0, 0),
      rings: [{ outer: rectangle(100, 100, 0, 0), holes: [rectangle(20, 20, 40, 40)] }],
    });
    const resolution = resolvePlotZone({
      plot: plot(rectangle(10, 10, 45, 45)),
      plotAreaM2: 100,
      rules: rulesWith([holed]),
    });
    expect(resolution.kind).toBe('unknown');
  });

  it('ignores the zone catalogue when the profile method is not official-plan', () => {
    const rules = { ...rulesWith([zoneA]), zoneDetermination: { method: 'reference-profile' as const, sourceIds: [] } };
    const resolution = resolvePlotZone({
      plot: plot(rectangle(20, 20, 10, 10)),
      plotAreaM2: 400,
      rules,
    });
    expect(resolution.kind).toBe('not-applicable');
  });
});

describe('strictest zone ordering', () => {
  it('prefers the lowest FAR, then the highest OSR, then the lowest height cap', () => {
    const low = syntheticZone({ zoneCode: 'far4', outer: rectangle(1, 1), farMax: 4, osrMinPercent: 3, maxHeightM: 60 });
    const high = syntheticZone({ zoneCode: 'far4-osr8', outer: rectangle(1, 1), farMax: 4, osrMinPercent: 8, maxHeightM: 60 });
    const higherFar = syntheticZone({ zoneCode: 'far8', outer: rectangle(1, 1), farMax: 8, osrMinPercent: 1, maxHeightM: 20 });
    expect(strictestOf([higherFar, low]).zoneCode).toBe('far4');
    expect(strictestOf([high, low]).zoneCode).toBe('far4-osr8');
  });
});

describe('effective zone numbers', () => {
  it('switches to the official plan numbers on a clean hit and labels the movement', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(20, 20, 10, 10)),
      plotAreaM2: 400,
      rules: rulesWith([zoneA, zoneB]),
    });
    expect(resolution.kind).toBe('single');
    const numbers = effectiveZoneNumbers({ rules: rulesWith([zoneA, zoneB]), resolution });
    expect(numbers).toMatchObject({ farMax: 10, osrMinPercent: 3, applied: 'resolved' });
  });

  it('applies the strictest zone figures when the plot straddles', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(50, 80, 75, 10)),
      plotAreaM2: 4000,
      rules: rulesWith([zoneA, zoneB]),
    });
    const numbers = effectiveZoneNumbers({ rules: rulesWith([zoneA, zoneB]), resolution });
    expect(numbers).toMatchObject({ farMax: 4, osrMinPercent: 6, applied: 'strictest' });
    expect(numbers.zone?.zoneCode).toBe('zone-b');
  });

  it('falls back to the declared fallback numbers only when nothing covers the plot', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(20, 20, 300, 300)),
      plotAreaM2: 400,
      rules: rulesWith([zoneA, zoneB]),
    });
    const numbers = effectiveZoneNumbers({ rules: rulesWith([zoneA, zoneB]), resolution });
    expect(numbers).toMatchObject({ farMax: 2, osrMinPercent: 9, applied: 'fallback' });
    expect(numbers.zone).toBeNull();
  });
});

describe('zone frame guard', () => {
  it('accepts the exact declaring origin and rejects a shift', () => {
    expect(frameCheck(rulesWith([zoneA]), ORIGIN)).toBe(true);
    expect(frameCheck(rulesWith([zoneA]), [100.6, 13.75])).toBe(false);
  });

  it('does not resolve in a frame whose origin was not provided', () => {
    const resolution = resolvePlotZone({
      plot: plot(rectangle(20, 20, 10, 10)),
      plotAreaM2: 400,
      rules: rulesWith([zoneA]),
      frameMatches: false,
    });
    expect(resolution.kind).toBe('not-applicable');
  });
});
