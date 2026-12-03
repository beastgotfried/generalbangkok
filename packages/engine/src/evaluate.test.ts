import { describe, expect, it } from 'vitest';
import { y9ReferenceProfile } from '@sitelens/data';
import type { Point2, Scenario } from '@sitelens/domain';
import { evaluateScenario } from './evaluate';
import { polygonArea, polygonSetKey, polygonsArea, unionPolygons } from './geometry';
import {
  localRing,
  makeScenario,
  rectangle,
  syntheticSource,
  toLonLat,
} from './test-fixtures';

function buildableArea(assessment: ReturnType<typeof evaluateScenario>): number {
  return polygonsArea(assessment.buildable);
}

function floorArea(assessment: ReturnType<typeof evaluateScenario>, schemeIndex: number): number {
  const scheme = assessment.schemes[schemeIndex];
  if (!scheme) return 0;
  return scheme.floors.reduce((sum, floor) => sum + floor.areaM2, 0);
}

describe('plot validity and rejection', () => {
  it('rejects a self-intersecting plot without repairing it', () => {
    const bowTie: Point2[] = [
      { x: 0, y: 0 },
      { x: 40, y: 40 },
      { x: 40, y: 0 },
      { x: 0, y: 40 },
    ];
    const assessment = evaluateScenario(makeScenario({ plotLocal: bowTie }));
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.schemes).toHaveLength(0);
    expect(assessment.buildable).toHaveLength(0);
    expect(assessment.plotAreaM2).toBe(0);
    const finding = assessment.findings.find((entry) => entry.id === 'plot-validity');
    expect(finding?.status).toBe('fail');
    expect(finding?.explanation).toMatch(/self-intersect/i);
    expect(assessment.warnings.join(' ')).toMatch(/not repaired/i);
  });

  it('rejects a plot with collinear consecutive vertices', () => {
    const plot: Point2[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 30 },
      { x: 0, y: 30 },
    ];
    const assessment = evaluateScenario(makeScenario({ plotLocal: plot }));
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.findings.find((entry) => entry.id === 'plot-validity')?.status).toBe('fail');
  });

  it('returns infeasible when setbacks collapse a narrow plot', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: rectangle(3, 30),
        rules: { sideSetbackM: 2 },
      }),
    );
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.buildable).toHaveLength(0);
    expect(assessment.schemes).toHaveLength(0);
    expect(assessment.findings.find((entry) => entry.id === 'buildable-area')?.status).toBe('fail');
    expect(assessment.warnings.join(' ')).toMatch(/collapses/i);
  });

  it('rejects a road centreline that crosses the plot', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: rectangle(100, 40, 0, -20),
        road: { a: { x: -20, y: 0 }, b: { x: 120, y: 0 }, widthM: 12 },
      }),
    );
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.findings.find((entry) => entry.id === 'road-frontage')?.status).toBe('fail');
    expect(assessment.warnings.join(' ')).toMatch(/crosses the plot/i);
  });
});

describe('concave plots and offsets', () => {
  const lShape: Point2[] = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 20 },
    { x: 30, y: 20 },
    { x: 30, y: 50 },
    { x: 0, y: 50 },
  ];

  it('keeps concave geometry and never replaces it with a bounding box', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: lShape,
        rules: { sideSetbackM: 1, farMax: 10, osrMinPercent: 0, roadHeightSlope: 0.2 },
        program: { targetFloors: 2, coverageRatio: 0.9 },
      }),
    );
    expect(assessment.verdict).not.toBe('infeasible');
    expect(assessment.schemes.length).toBeGreaterThan(0);
    expect(assessment.buildable.length).toBeGreaterThan(0);
    const area = buildableArea(assessment);
    expect(area).toBeGreaterThan(1500);
    expect(area).toBeLessThan(2100);
    expect(area).toBeLessThan(60 * 50);
    for (const polygon of assessment.buildable) {
      expect(polygon.outer.length).toBeGreaterThan(4);
    }
  });

  it('supports a split buildable region when a narrow neck collapses', () => {
    const dumbbell: Point2[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 9 },
      { x: 40, y: 9 },
      { x: 40, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 40, y: 20 },
      { x: 40, y: 11 },
      { x: 20, y: 11 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: dumbbell,
        rules: { sideSetbackM: 2, farMax: 10, osrMinPercent: 0, roadHeightSlope: 0.2 },
        program: { targetFloors: 2, coverageRatio: 0.95 },
      }),
    );
    expect(assessment.buildable.length).toBe(2);
    expect(assessment.warnings.join(' ')).toMatch(/disconnected/i);
  });
});

describe('candidate generation and budgets', () => {
  it('generates two distinct positive candidates, not duplicates', () => {
    const assessment = evaluateScenario(
      makeScenario({
        program: { targetFloors: 5, coverageRatio: 0.6 },
        rules: { farMax: 4, osrMinPercent: 0, roadHeightSlope: 1.5 },
      }),
    );
    expect(assessment.verdict).not.toBe('infeasible');
    expect(assessment.schemes).toHaveLength(2);
    const first = assessment.schemes[0]!;
    const second = assessment.schemes[1]!;
    expect(first.metrics.floors).toBeGreaterThan(0);
    expect(second.metrics.floors).toBeGreaterThan(0);
    expect(first.metrics.heightM).toBeGreaterThan(0);
    expect(second.metrics.heightM).toBeGreaterThan(0);
    const firstGround = polygonSetKey(first.floors[0]!.polygons);
    const secondGround = polygonSetKey(second.floors[0]!.polygons);
    expect(firstGround).not.toBe(secondGround);
    expect(first.metrics.footprintAreaM2).toBeGreaterThan(0);
    expect(second.metrics.footprintAreaM2).toBeGreaterThan(0);
  });

  it('keeps the GFA ledger exact and inside the FAR budget', () => {
    const assessment = evaluateScenario(
      makeScenario({
        road: { widthM: 24, a: { x: -20, y: -20 }, b: { x: 120, y: -20 } },
        program: { targetFloors: 10, coverageRatio: 0.9 },
        rules: { farMax: 2, osrMinPercent: 0, roadHeightSlope: 0.2, sideSetbackM: 2 },
      }),
    );
    const farCapM2 = 2 * assessment.plotAreaM2;
    expect(assessment.schemes.length).toBeGreaterThan(0);
    for (let index = 0; index < assessment.schemes.length; index += 1) {
      const scheme = assessment.schemes[index]!;
      expect(floorArea(assessment, index)).toBeCloseTo(scheme.metrics.grossFloorAreaM2, 6);
      expect(scheme.metrics.grossFloorAreaM2).toBeLessThanOrEqual(farCapM2 + 1e-6);
      expect(scheme.metrics.far).toBeLessThanOrEqual(2 + 1e-9);
      expect(assessment.maxGfaM2).toBeGreaterThanOrEqual(scheme.metrics.grossFloorAreaM2 - 1e-6);
    }
    expect(assessment.maxGfaM2).toBeLessThanOrEqual(farCapM2 + 1e-6);
    expect(assessment.maxGfaM2).toBeGreaterThan(0);
  });

  it('uses GFA, not plot area, as the OSR denominator and binds the budget', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: rectangle(100, 100),
        road: { widthM: 24, a: { x: -20, y: -20 }, b: { x: 120, y: -20 } },
        program: { targetFloors: 8, coverageRatio: 0.9 },
        rules: {
          farMax: 10,
          osrMinPercent: 20,
          sideSetbackM: 2,
          roadHeightSlope: 0.2,
        },
      }),
    );
    expect(assessment.schemes.length).toBe(2);
    const first = assessment.schemes[0]!;
    expect(first.metrics.osrPercent).toBeCloseTo(20, 1);
    expect(first.metrics.openSpaceM2 / first.metrics.plotAreaM2).not.toBeCloseTo(0.2, 2);
    for (const scheme of assessment.schemes) {
      expect(scheme.metrics.osrPercent).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(scheme.metrics.grossFloorAreaM2).toBeGreaterThan(0);
      expect(scheme.metrics.footprintAreaM2).toBeLessThanOrEqual(10000 * 0.9 + 1e-6);
    }
  });

  it('never increases available area for a larger side setback', () => {
    const smallSetback = evaluateScenario(
      makeScenario({
        program: { targetFloors: 5, coverageRatio: 0.95 },
        rules: { farMax: 10, osrMinPercent: 0, sideSetbackM: 2, roadHeightSlope: 0.2 },
      }),
    );
    const largeSetback = evaluateScenario(
      makeScenario({
        program: { targetFloors: 5, coverageRatio: 0.95 },
        rules: { farMax: 10, osrMinPercent: 0, sideSetbackM: 5, roadHeightSlope: 0.2 },
      }),
    );
    expect(buildableArea(largeSetback)).toBeLessThan(buildableArea(smallSetback));
    expect(largeSetback.maxGfaM2).toBeLessThanOrEqual(smallSetback.maxGfaM2 + 1e-6);
    const smallGfa = Math.max(...smallSetback.schemes.map((scheme) => scheme.metrics.grossFloorAreaM2));
    const largeGfa = Math.max(...largeSetback.schemes.map((scheme) => scheme.metrics.grossFloorAreaM2));
    expect(largeGfa).toBeLessThan(smallGfa);
  });
});

describe('road-height slicing', () => {
  it('cuts each floor at its top elevation and keeps the plot-interior side', () => {
    const assessment = evaluateScenario(
      makeScenario({
        program: { targetFloors: 8, coverageRatio: 1 },
        rules: {
          farMax: 10,
          osrMinPercent: 0,
          sideSetbackM: 2,
          roadHeightSlope: 0.5,
          highRise: { thresholdM: 23, minimumRoadWidthM: 12, setbackM: 6 },
        },
      }),
    );
    expect(assessment.envelope.length).toBe(8);
    const ground = assessment.envelope[0]!;
    const top = assessment.envelope[7]!;
    expect(top.areaM2).toBeLessThan(ground.areaM2);
    const groundMinY = Math.min(...ground.polygons.flatMap((polygon) => polygon.outer.map((point) => point.y)));
    const topMinY = Math.min(...top.polygons.flatMap((polygon) => polygon.outer.map((point) => point.y)));
    expect(groundMinY).toBeCloseTo(6, 5);
    expect(topMinY).toBeCloseTo(30, 5); // opposite road boundary y=-18 + (8 * 3 m) / 0.5
    for (let index = 1; index < assessment.envelope.length; index += 1) {
      expect(assessment.envelope[index]!.areaM2).toBeLessThanOrEqual(
        assessment.envelope[index - 1]!.areaM2 + 1e-6,
      );
    }
  });
});

describe('determinism and evidence gating', () => {
  it('returns byte-for-byte deterministic output for the same input', () => {
    const scenario = makeScenario({
      program: { targetFloors: 5, coverageRatio: 0.6 },
      rules: { farMax: 4, osrMinPercent: 0, roadHeightSlope: 1.5 },
    });
    const first = evaluateScenario(scenario);
    const second = evaluateScenario(JSON.parse(JSON.stringify(scenario)) as Scenario);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.inputFingerprint).toBe(second.inputFingerprint);
    expect(first.inputFingerprint).toMatch(/^fnv1a64:[0-9a-f]{16}$/);

    const reversedScenario = { ...scenario, plot: [...scenario.plot].reverse() };
    const reversed = evaluateScenario(reversedScenario);
    expect(reversed.inputFingerprint).toBe(first.inputFingerprint);
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(first));
  });

  it('stays indeterminate when plot, zone, road, or rule evidence is not verified', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotEvidence: 'assumed',
        zoneEvidence: 'unknown',
        road: { evidence: 'assumed' },
        rules: { status: 'reference' },
      }),
    );
    expect(assessment.schemes.length).toBe(2);
    expect(assessment.verdict).toBe('indeterminate');
    expect(assessment.findings.find((entry) => entry.id === 'plot-evidence')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'zone-evidence')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'road-width-evidence')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'rule-status')?.status).toBe('unknown');
    for (const scheme of assessment.schemes) {
      expect(scheme.findings.some((entry) => entry.status === 'fail')).toBe(false);
    }
  });

  it('stays indeterminate even when evidence flags are verified because legal coverage is omitted', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotEvidence: 'verified',
        zoneEvidence: 'verified',
        road: { evidence: 'verified' },
        rules: { status: 'verified', sources: [syntheticSource('source:verified-test')] },
      }),
    );
    expect(assessment.schemes.length).toBe(2);
    expect(assessment.findings.some((entry) => entry.status === 'unknown')).toBe(true);
    expect(assessment.findings.find((entry) => entry.id === 'high-rise-access-coverage')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'use-overlay-coverage')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'permeability-coverage')?.status).toBe('unknown');
    expect(assessment.verdict).toBe('indeterminate');
  });
});

describe('height profile gates', () => {
  it('caps candidates below the high-rise threshold when road width is insufficient', () => {
    const assessment = evaluateScenario(
      makeScenario({
        program: { targetFloors: 10, coverageRatio: 0.9 },
        road: { widthM: 8 },
        rules: { farMax: 10, osrMinPercent: 0, roadHeightSlope: 0.2, sideSetbackM: 2 },
      }),
    );
    expect(assessment.schemes.length).toBeGreaterThan(0);
    for (const scheme of assessment.schemes) {
      expect(scheme.metrics.heightM).toBeLessThan(23);
    }
    expect(assessment.findings.find((entry) => entry.id === 'high-rise-gate')?.status).toBe('fail');
    expect(assessment.verdict).toBe('indeterminate');
  });

  it('applies the absolute height cap to the envelope and schemes', () => {
    const assessment = evaluateScenario(
      makeScenario({
        program: { targetFloors: 20, coverageRatio: 0.9 },
        road: { widthM: 24, a: { x: -20, y: -20 }, b: { x: 120, y: -20 } },
        rules: {
          farMax: 10,
          osrMinPercent: 0,
          roadHeightSlope: 0.2,
          absoluteHeightM: 21,
          sideSetbackM: 2,
        },
      }),
    );
    expect(assessment.envelope.length).toBe(7);
    for (const floor of assessment.envelope) {
      expect(floor.elevationM + floor.heightM).toBeLessThanOrEqual(21 + 1e-9);
    }
    for (const scheme of assessment.schemes) {
      expect(scheme.metrics.heightM).toBeLessThanOrEqual(21 + 1e-9);
    }
  });
});

describe('reference profile alignment', () => {
  it('cites the actual Bangkok profile sources and separates land open space from OSR', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: rectangle(100, 100),
        road: { widthM: 24, a: { x: -20, y: -20 }, b: { x: 120, y: -20 } },
        program: { targetFloors: 10, coverageRatio: 0.9 },
        rules: y9ReferenceProfile,
      }),
    );
    expect(assessment.schemes.length).toBeGreaterThan(0);
    const first = assessment.schemes[0]!;
    expect(first.findings.find((entry) => entry.id === 'far')?.sourceIds).toContain('bkk-plan-2013');
    expect(first.findings.find((entry) => entry.id === 'osr')?.sourceIds).toContain('bkk-plan-2013');
    const landOpenSpace = first.findings.find((entry) => entry.id === 'land-open-space');
    expect(landOpenSpace?.sourceIds).toEqual(expect.arrayContaining(['mr33', 'bma-building-2544']));
    expect(landOpenSpace?.limit).toBeCloseTo(0.3, 9);
    expect(landOpenSpace?.measured).toBeGreaterThanOrEqual(0.3 - 1e-6);
    expect(first.metrics.osrPercent).toBeGreaterThanOrEqual(4.5 - 1e-6);
    expect(first.metrics.footprintAreaM2).toBeLessThanOrEqual(0.7 * 10000 + 1e-6);
    for (const scheme of assessment.schemes) {
      expect(assessment.maxGfaM2).toBeGreaterThanOrEqual(scheme.metrics.grossFloorAreaM2 - 1e-6);
    }
    expect(assessment.verdict).toBe('indeterminate');

    const access = assessment.findings.find((entry) => entry.id === 'high-rise-access-coverage');
    expect(access?.status).toBe('unknown');
    expect(access?.sourceIds).toContain('mr33');
    expect(assessment.findings.find((entry) => entry.id === 'extra-large-coverage')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'road-18m-coverage')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'use-overlay-coverage')?.status).toBe('unknown');
    expect(assessment.findings.find((entry) => entry.id === 'permeability-coverage')?.status).toBe('unknown');
  });

  it('applies the high-rise setback from the public road boundary, not only the plot edge', () => {
    // The plot starts 2 m inside the 12 m road reserve. A 6 m all-round offset
    // from the plot edge would stop 4 m from the centreline; the high-rise
    // public-road condition must stop 6 m beyond the near road edge.
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: rectangle(100, 80, 0, -4),
        road: { a: { x: -20, y: -8 }, b: { x: 120, y: -8 }, widthM: 12 },
        program: { targetFloors: 8, coverageRatio: 1 },
        rules: {
          farMax: 10,
          osrMinPercent: 0,
          sideSetbackM: 2,
          roadHeightSlope: 2,
          highRise: { thresholdM: 23, minimumRoadWidthM: 10, setbackM: 6 },
        },
      }),
    );
    expect(assessment.schemes.length).toBe(2);
    const highRiseScheme = assessment.schemes[1]!;
    expect(highRiseScheme.metrics.heightM).toBeGreaterThanOrEqual(23);
    const groundMinY = Math.min(
      ...highRiseScheme.floors[0]!.polygons.flatMap((polygon) => polygon.outer.map((point) => point.y)),
    );
    expect(groundMinY).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(highRiseScheme.findings.find((entry) => entry.id === 'high-rise-road-edge-setback')?.status).toBe('pass');
  });
});

describe('envelope and budget separation', () => {
  it('reports a coupled maxGfa that is not the raw envelope GFA', () => {
    const assessment = evaluateScenario(
      makeScenario({
        program: { targetFloors: 10, coverageRatio: 0.9 },
        road: { widthM: 24, a: { x: -20, y: -20 }, b: { x: 120, y: -20 } },
        rules: { farMax: 2, osrMinPercent: 0, roadHeightSlope: 0.2, sideSetbackM: 2 },
      }),
    );
    const envelopeGfa = assessment.envelope.reduce((sum, floor) => sum + floor.areaM2, 0);
    expect(assessment.maxGfaM2).toBeGreaterThan(0);
    expect(assessment.maxGfaM2).toBeLessThanOrEqual(2 * assessment.plotAreaM2 + 1e-6);
    expect(envelopeGfa).toBeGreaterThan(assessment.maxGfaM2);
    expect(assessment.warnings.join(' ')).toMatch(/coupled budget upper bound/i);
  });

  it('uses the union of rendered floor plates for coverage and open space', () => {
    const assessment = evaluateScenario(
      makeScenario({
        program: { targetFloors: 5, coverageRatio: 0.6 },
        rules: { farMax: 4, osrMinPercent: 0, roadHeightSlope: 1.5 },
      }),
    );
    for (const scheme of assessment.schemes) {
      const union = unionPolygons(scheme.floors.flatMap((floor) => floor.polygons));
      expect(polygonsArea(union)).toBeCloseTo(scheme.metrics.footprintAreaM2, 5);
      expect(scheme.metrics.openSpaceM2).toBeCloseTo(
        scheme.metrics.plotAreaM2 - scheme.metrics.footprintAreaM2,
        5,
      );
    }
  });
});
describe('reporting an infeasible or disconnected result', () => {
  /** A 1 m height cap cannot fit one 3 m floor, but the land is still buildable. */
  const heightCapped = () =>
    evaluateScenario(
      makeScenario({
        plotLocal: rectangle(100, 80),
        program: { floorHeightM: 3 },
        rules: { absoluteHeightM: 1 },
      }),
    );

  it('keeps the buildable region when only the height cap failed', () => {
    const assessment = heightCapped();
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.buildable.length).toBeGreaterThan(0);
    expect(buildableArea(assessment)).toBeGreaterThan(0);
  });

  it('states each warning once', () => {
    const { warnings } = heightCapped();
    expect(warnings.length).toBeGreaterThan(0);
    expect(new Set(warnings).size).toBe(warnings.length);
  });

  /**
   * A dumbbell with a 6 m neck. The 2 m side setback leaves the neck connected,
   * so the low-rise region is whole; the 6 m high-rise setback consumes it.
   */
  const neckedDumbbell: Point2[] = [
    { x: 0, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 27 }, { x: 60, y: 27 },
    { x: 60, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 50 }, { x: 60, y: 50 },
    { x: 60, y: 33 }, { x: 40, y: 33 }, { x: 40, y: 50 }, { x: 0, y: 50 },
  ];

  it('reports a high-rise region the high-rise setback split in two', () => {
    const assessment = evaluateScenario(
      makeScenario({
        plotLocal: neckedDumbbell,
        program: { targetFloors: 10, floorHeightM: 3 },
      }),
    );
    // The low-rise region keeps its neck, so this is only about the high-rise path.
    expect(assessment.buildable.length).toBe(1);
    expect(assessment.warnings).toContain(
      'The high-rise buildable region is disconnected into 2 parts. Each part is available to the same scheme; no connecting structure is invented.',
    );
  });
});
