import { describe, expect, it } from 'vitest';
import { siteContext, referenceRules } from '@sitelens/data';
import { evaluateScenario } from '@sitelens/engine';
import { initialScenario } from './storage';

describe('bundled Ari studies with the reference engine', () => {
  for (const preset of siteContext.presets) {
    for (const use of ['condominium', 'office'] as const) {
      it(`${preset.name} / ${use}: produces distinct accounted-for concepts without verified approval`, () => {
        const base = initialScenario(siteContext, referenceRules);
        const scenario = { ...base, id: preset.id, plot: preset.ring, road: preset.road, program: { ...base.program, use, floorHeightM: use === 'office' ? 3.6 : 3.2 } };
        const assessment = evaluateScenario(scenario);
        expect(assessment.schemes.length).toBe(2);
        expect(assessment.verdict).toBe('indeterminate');
        expect(assessment.schemes[0]!.metrics.footprintAreaM2).not.toBeCloseTo(assessment.schemes[1]!.metrics.footprintAreaM2, 1);
        for (const scheme of assessment.schemes) {
          expect(scheme.verdict).toBe('indeterminate');
          expect(scheme.metrics.grossFloorAreaM2).toBeCloseTo(scheme.floors.reduce((sum, floor) => sum + floor.areaM2, 0), 6);
          expect(scheme.metrics.far).toBeLessThanOrEqual(referenceRules.farMax + 1e-7);
          expect(scheme.metrics.osrPercent).toBeGreaterThanOrEqual(referenceRules.osrMinPercent - 1e-7);
          expect(scheme.metrics.openSpaceM2 / assessment.plotAreaM2).toBeGreaterThanOrEqual(referenceRules.minimumOpenSpaceRatio[use] - 1e-7);
        }
        for (const finding of [...assessment.findings, ...assessment.schemes.flatMap(scheme => scheme.findings)]) {
          if (finding.status !== 'pass' || finding.measured === null || finding.limit === null) continue;
          if (finding.relation === 'at-least') expect(finding.measured, finding.label).toBeGreaterThanOrEqual(finding.limit - 1e-5);
          if (finding.relation === 'at-most') expect(finding.measured, finding.label).toBeLessThanOrEqual(finding.limit + 1e-5);
        }
      });
    }
  }
});
