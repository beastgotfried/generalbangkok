import { describe, expect, it } from 'vitest';
import { referenceRules, siteContext } from '@sitelens/data';
import type { Scenario } from '@sitelens/domain';
import { evaluateScenario } from './evaluate';

/** The shipped Silom study, seeded the way the workspace seeds it. */
function silomScenario(overrides: Partial<Scenario['program']> = {}): Scenario {
  const preset = siteContext.presets[0]!;
  return {
    schemaVersion: 1,
    id: preset.id,
    siteId: siteContext.id,
    origin: siteContext.origin,
    plot: preset.ring,
    plotEvidence: 'assumed',
    zoneEvidence: 'unknown',
    road: preset.road,
    program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6, ...overrides },
    rules: referenceRules,
  };
}

/** Every combination the workspace controls can actually produce. */
const sliderRange = () => {
  const cases: { use: 'condominium' | 'office'; floorHeightM: number; targetFloors: number }[] = [];
  for (const use of ['condominium', 'office'] as const) {
    for (const floorHeightM of [2.8, 3.2, 3.6, 4.5]) {
      for (let targetFloors = 1; targetFloors <= 30; targetFloors += 1) {
        cases.push({ use, floorHeightM, targetFloors });
      }
    }
  }
  return cases;
};

describe('the shipped Silom study across the whole input range', () => {
  it('evaluates every reachable storey, height and use without throwing', () => {
    for (const program of sliderRange()) {
      expect(
        () => evaluateScenario(silomScenario(program)),
        `${program.use} at ${program.targetFloors} floors of ${program.floorHeightM} m`,
      ).not.toThrow();
    }
  });

  it('evaluates every preset across the storey range without throwing', () => {
    for (const preset of siteContext.presets) {
      for (let targetFloors = 1; targetFloors <= 30; targetFloors += 1) {
        const scenario = { ...silomScenario({ targetFloors }), id: preset.id, plot: preset.ring, road: preset.road };
        expect(() => evaluateScenario(scenario), `${preset.id} at ${targetFloors} floors`).not.toThrow();
      }
    }
  });

  /**
   * The footprint is read off the largest plate rather than a union of all of
   * them. That identity is only sound while plates stay nested, so the property
   * is asserted directly instead of being left as a comment.
   */
  it('keeps floor plates nested, so the largest plate is the footprint', () => {
    for (const program of sliderRange()) {
      const assessment = evaluateScenario(silomScenario(program));
      const label = `${program.use} at ${program.targetFloors} floors of ${program.floorHeightM} m`;
      for (const plates of [assessment.envelope, ...assessment.schemes.map(scheme => scheme.floors)]) {
        for (let level = 1; level < plates.length; level += 1) {
          expect(plates[level]!.areaM2, `${label} level ${level + 1}`).toBeLessThanOrEqual(
            plates[level - 1]!.areaM2 + 1e-6,
          );
        }
      }
      for (const scheme of assessment.schemes) {
        if (scheme.floors.length === 0) continue;
        expect(scheme.metrics.footprintAreaM2, `${label} footprint`).toBeCloseTo(
          Math.max(...scheme.floors.map(floor => floor.areaM2)),
          6,
        );
      }
    }
  });

  it('keeps the floor ledger equal to reported gross floor area everywhere', () => {
    for (const program of sliderRange()) {
      const assessment = evaluateScenario(silomScenario(program));
      for (const scheme of assessment.schemes) {
        const sum = scheme.floors.reduce((total, floor) => total + floor.areaM2, 0);
        expect(scheme.metrics.grossFloorAreaM2).toBeCloseTo(sum, 6);
      }
    }
  });
});
