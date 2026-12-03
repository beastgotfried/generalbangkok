import { describe, expect, it } from 'vitest';
import { referenceRules, siteContext, y9ReferenceProfile } from '@sitelens/data';
import type { LonLat, Point2, Scenario, ZonedPlanArea } from '@sitelens/domain';
import { evaluateScenario } from './evaluate';
import { ORIGIN, makeScenario, rectangle } from './test-fixtures';

/**
 * The shipped Silom study through the published plan zone pipeline. These
 * scenarios mirror the workspace seeding: real context origin, synthetic study
 * boundary, the product rule profile.
 */
function silomPresetScenario(presetIndex = 0): Scenario {
  const preset = siteContext.presets[presetIndex];
  if (!preset) throw new Error('No study preset in the context snapshot.');
  return {
    schemaVersion: 1,
    id: preset.id,
    siteId: siteContext.id,
    origin: siteContext.origin,
    plot: preset.ring,
    plotEvidence: 'assumed',
    zoneEvidence: 'unknown',
    road: preset.road,
    program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6 },
    rules: referenceRules,
  };
}

function shiftedPreset(dLon: number): Scenario {
  const scenario = silomPresetScenario(0);
  const shift = ([lon, lat]: LonLat): LonLat => [lon + dLon, lat];
  return {
    ...scenario,
    plot: scenario.plot.map(shift),
    road: { ...scenario.road, a: shift(scenario.road.a), b: shift(scenario.road.b) },
  };
}

function syntheticRules(areas: ZonedPlanArea[]) {
  return {
    ...makeScenario({}).rules,
    zoneDetermination: { method: 'official-plan' as const, sourceIds: ['synthetic:zone-service'] },
    zoneFrame: { origin: ORIGIN, bounds: { minX: -200, minY: 0, maxX: 200, maxY: 120 } },
    zoneAreas: areas,
  };
}

function syntheticZone(overrides: Partial<ZonedPlanArea>, outer: Point2[]): ZonedPlanArea {
  return {
    zoneCode: 'synthetic',
    familyCode: 'synthetic',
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
    ...overrides,
  };
}

describe('the shipped Silom study resolves its zone from the published plan layer', () => {
  it('reads zone พ.5-6 with the published FAR 10 and OSR 3 for every preset', () => {
    for (const preset of siteContext.presets) {
      const presetIndex = siteContext.presets.indexOf(preset);
      const assessment = evaluateScenario(silomPresetScenario(presetIndex));
      const resolution = assessment.findings.find((finding) => finding.id === 'zone-plan-resolution');
      expect(resolution?.status, `${preset.id} zone resolution`).toBe('pass');
      expect(resolution?.explanation).toContain('พ.5-6');
      expect(resolution?.explanation).toContain('FAR not more than 10:1');
      expect(resolution?.explanation).toContain('OSR not less than 3%');
      const far = assessment.schemes[0]?.findings.find((finding) => finding.id === 'far');
      expect(far?.limit, `${preset.id} far limit`).toBe(10);
      expect(far?.sourceIds).toContain('bma-plan-2556-zone-service');
      const osr = assessment.schemes[0]?.findings.find((finding) => finding.id === 'osr');
      expect(osr?.limit, `${preset.id} osr floor`).toBe(3);
    }
  });

  it('says a plan-data zone read is stronger evidence than an assumed profile', () => {
    const assessment = evaluateScenario(silomPresetScenario(0));
    const evidence = assessment.findings.find((finding) => finding.id === 'zone-evidence');
    expect(evidence?.status).toBe('pass');
    expect(evidence?.explanation).toContain('published plan layer');
    expect(evidence?.explanation).toContain('stronger evidence than an assumed reference profile');
    expect(evidence?.explanation).toContain('พ.5-6');
  });

  it('names the zone in the budget findings and stops using the stale Y.9 label', () => {
    const assessment = evaluateScenario(silomPresetScenario(0));
    const far = assessment.schemes[0]?.findings.find((finding) => finding.id === 'far');
    expect(far?.explanation).toContain('พ.5-6');
    expect(far?.explanation).toContain('plan-zone limit');
    expect(assessment.warnings.some((warning) => warning.includes('พ.5-6 OSR'))).toBe(true);
    expect(assessment.warnings.some((warning) => warning.includes('Y.9 (fallback)'))).toBe(false);
  });

  it('keeps the overall verdict indeterminate even with a verified zone', () => {
    const assessment = evaluateScenario(silomPresetScenario(0));
    expect(assessment.verdict).toBe('indeterminate');
    expect(assessment.schemes).toHaveLength(2);
  });
});

describe('fallback, straddle and unknown zone behaviour in the assessment', () => {
  it('labels the Y.9 fallback when the plot resolves to no cached zone', () => {
    const assessment = evaluateScenario(shiftedPreset(0.5));
    const resolution = assessment.findings.find((finding) => finding.id === 'zone-plan-resolution');
    expect(resolution?.status).toBe('unknown');
    expect(resolution?.explanation).toContain('no cached plan polygon covers any part of the plot');
    expect(assessment.findings.find((finding) => finding.id === 'zone-evidence')?.status).toBe('unknown');
    const far = assessment.schemes[0]?.findings.find((finding) => finding.id === 'far');
    expect(far?.limit).toBe(7);
    const osr = assessment.schemes[0]?.findings.find((finding) => finding.id === 'osr');
    expect(osr?.limit).toBe(4.5);
    const fallbackWarning = assessment.warnings.find((warning) => warning.includes('labelled fallback'));
    expect(fallbackWarning).toBeDefined();
    expect(fallbackWarning).toContain('Y.9');
  });

  it('applies the strictest zone and names every zone with its area when a plot straddles', () => {
    const zoneLeft = syntheticZone({ zoneCode: 'left', farMax: 10, osrMinPercent: 3 }, rectangle(200, 120, -200, 0));
    const zoneRight = syntheticZone({ zoneCode: 'right', farMax: 5, osrMinPercent: 6 }, rectangle(200, 120, 0, 0));
    // 60 m wide, so 30 m sits in each zone.
    const scenario = makeScenario({ plotLocal: rectangle(60, 60, -30, 40), rules: syntheticRules([zoneLeft, zoneRight]) });
    const assessment = evaluateScenario(scenario);
    const resolution = assessment.findings.find((finding) => finding.id === 'zone-plan-resolution');
    expect(resolution?.status).toBe('unknown');
    expect(resolution?.explanation).toContain('straddles');
    expect(resolution?.explanation).toContain('left');
    expect(resolution?.explanation).toContain('right');
    expect(resolution?.explanation).toContain('strictest');
    const far = assessment.schemes[0]?.findings.find((finding) => finding.id === 'far');
    expect(far?.limit).toBe(5);
    expect(assessment.warnings.some((warning) => warning.includes('strictest zone'))).toBe(true);
  });

  it('flags a plot inside the boundary caution distance and keeps the zone pass', () => {
    const zoneMain = syntheticZone({ zoneCode: 'main', farMax: 8, osrMinPercent: 4 }, rectangle(200, 120, -200, 0));
    const zoneNext = syntheticZone({ zoneCode: 'next', farMax: 10, osrMinPercent: 3 }, rectangle(200, 120, 0, 0));
    // The plot ends 8 m short of the shared zone edge.
    const scenario = makeScenario({ plotLocal: rectangle(12, 40, -20, 40), rules: syntheticRules([zoneMain, zoneNext]) });
    const assessment = evaluateScenario(scenario);
    const resolution = assessment.findings.find((finding) => finding.id === 'zone-plan-resolution');
    expect(resolution?.status).toBe('pass');
    expect(resolution?.explanation).toContain('Caution');
    expect(resolution?.explanation).toContain('main');
    expect(assessment.warnings.some((warning) => warning.includes('m of the'))).toBe(true);
  });

  it('refuses to fabricate GFA when the resolved zone sets FAR 0', () => {
    const deadZone = syntheticZone({ zoneCode: 'no-far', farMax: 0, osrMinPercent: 0 }, rectangle(400, 120, -200, 0));
    const scenario = makeScenario({ plotLocal: rectangle(60, 60, -30, 40), rules: syntheticRules([deadZone]) });
    const assessment = evaluateScenario(scenario);
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.schemes).toHaveLength(0);
    expect(assessment.warnings.some((warning) => warning.includes('FAR 0'))).toBe(true);
  });

  it('does not run the published lookup when the frame origin mismatches, and says so', () => {
    const assessment = evaluateScenario(makeScenario({ rules: referenceRules, plotLocal: rectangle(60, 60, -30, 40) }));
    expect(assessment.findings.some((finding) => finding.id === 'zone-plan-resolution')).toBe(false);
    expect(assessment.warnings.some((warning) => warning.includes('was not applied'))).toBe(true);
  });
});

describe('plain Y.9 reference profile keeps its previous behaviour', () => {
  it('produces no published plan resolution finding and keeps the Y.9 numbers', () => {
    const scenario = makeScenario({ rules: y9ReferenceProfile, plotLocal: rectangle(100, 100, 0, 0) });
    const assessment = evaluateScenario(scenario);
    expect(assessment.findings.some((finding) => finding.id === 'zone-plan-resolution')).toBe(false);
    const far = assessment.schemes[0]?.findings.find((finding) => finding.id === 'far');
    expect(far?.limit).toBe(7);
    expect(assessment.warnings.some((warning) => warning.includes('Y.9 OSR'))).toBe(true);
  });
});
