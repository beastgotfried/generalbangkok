import { describe, expect, it } from 'vitest';
import { referenceRules, y9ReferenceProfile, siteContext } from '@sitelens/data';
import type { Program, Scenario } from '@sitelens/domain';
import { MIN_USABLE_PLATE_AREA_M2, evaluateScenario } from './evaluate';
import { polygonArea } from './geometry';

// The spike regression was calibrated on the Y.9 reference budget. The
// published พ.5 zone now permits the taller result, so the historical
// scenario keeps the Y.9 numbers while the official-profile behaviour is
// covered in zone-evaluation.test.ts.
const silomScenario = (targetFloors: number): Scenario => {
  const preset = siteContext.presets[0];
  if (!preset) throw new Error('No study preset in the context snapshot.');
  return {
    schemaVersion: 1,
    id: 'silom-study',
    siteId: siteContext.id,
    origin: siteContext.origin,
    plot: preset.ring,
    plotEvidence: 'assumed',
    zoneEvidence: 'unknown',
    road: preset.road,
    program: {
      use: 'condominium',
      floorHeightM: 3.2,
      targetFloors,
      coverageRatio: 0.6,
    } satisfies Program,
    rules: { ...y9ReferenceProfile },
  };
};

/**
 * A floor plate below the minimum usable area is a spike, not a storey. The
 * shipped Silom study booked a 13 m² plate as storey 29, inflating both the
 * floor count and the GFA with space no one can let or occupy. These tests
 * hold the floor gate.
 */
describe('sub-minimum plates are not booked as storeys', () => {
  it('never books the 13 m² spike that rendered as storey 29', () => {
    const assessment = evaluateScenario(silomScenario(30));
    const slender = assessment.schemes
      .sort((left, right) => right.metrics.floors - left.metrics.floors)[0];
    expect(slender).toBeDefined();
    // No counted floor is below the minimum usable plate area: the 13.5 m²
    // scrap the old search pinned as storey 29 is not a floor, and the search
    // must either stop below it or find a wider plate that clears the gate.
    for (const floor of slender!.floors) {
      expect(floor.areaM2, `floor ${floor.level}`).toBeGreaterThanOrEqual(MIN_USABLE_PLATE_AREA_M2);
    }
    // The spike is excluded whole: GFA and the floor count match the kept plates.
    const kept = slender!.floors.reduce((sum, floor) => sum + floor.areaM2, 0);
    expect(slender!.metrics.grossFloorAreaM2).toBeCloseTo(kept, 6);
    expect(slender!.metrics.floors).toBe(slender!.floors.length);
    // The spike no longer props up the 30-storey target.
    expect(slender!.metrics.floors).toBeLessThan(30);
    // The floor count the reader sees agrees with the metric, and its
    // explanation names the minimum that stops a spike being a storey.
    const floorCount = slender!.findings.find(finding => finding.id === 'floor-count');
    expect(floorCount?.measured).toBe(slender!.metrics.floors);
    expect(floorCount?.explanation).toContain(String(MIN_USABLE_PLATE_AREA_M2));
    const ledger = slender!.findings.find(finding => finding.id === 'gfa-ledger');
    expect(ledger?.explanation).toContain(String(MIN_USABLE_PLATE_AREA_M2));
  });

  it('keeps the height envelope whole when no envelope plate is below the minimum', () => {
    // The envelope's smallest plate on this study is hundreds of m², so the
    // envelope ledger must keep its full sum even though the rendered scheme
    // drops its own spike.
    const assessment = evaluateScenario(silomScenario(30));
    const envelopeSum = assessment.envelope.reduce((sum, plate) => sum + plate.areaM2, 0);
    const envelope = assessment.findings.find(finding => finding.id === 'envelope-gfa');
    expect(envelope?.measured).toBeCloseTo(envelopeSum, 6);
    for (const plate of assessment.envelope) {
      expect(plate.areaM2).toBeGreaterThanOrEqual(MIN_USABLE_PLATE_AREA_M2);
    }
  });
});

/**
 * The courtyard preset is the case the per-island gate exists for: at 30
 * storeys the road-height plane cuts the slender massing into two pieces on
 * the upper floors, and the smaller piece shrank below 25 m². Summing both
 * pieces let the storey through as a whole, so the floor count and the GFA
 * were padded with an island no unit could stand on.
 */
const courtyardScenario = (targetFloors: number): Scenario => {
  const preset = siteContext.presets[1];
  if (!preset) throw new Error('No courtyard preset in the context snapshot.');
  return {
    schemaVersion: 1,
    id: preset.id,
    siteId: siteContext.id,
    origin: siteContext.origin,
    plot: preset.ring,
    plotEvidence: 'assumed',
    zoneEvidence: 'unknown',
    road: preset.road,
    program: {
      use: 'condominium',
      floorHeightM: 3.2,
      targetFloors,
      coverageRatio: 0.6,
    } satisfies Program,
    rules: { ...referenceRules },
  };
};

describe('a split storey is counted island by island', () => {
  it('counts only Courtyard islands of at least 25 m² on Scheme 02 at 30 storeys', () => {
    const assessment = evaluateScenario(courtyardScenario(30));
    const scheme = assessment.schemes[1];
    expect(scheme).toBeDefined();
    let islands = 0;
    for (const floor of scheme!.floors) {
      // The plate area is exactly the sum of the islands it kept, so no
      // filtered sliver can hide inside the ledger.
      const kept = floor.polygons.reduce((sum, polygon) => sum + polygonArea(polygon), 0);
      expect(floor.areaM2).toBeCloseTo(kept, 6);
      expect(floor.areaM2).toBeGreaterThanOrEqual(MIN_USABLE_PLATE_AREA_M2);
      for (const polygon of floor.polygons) {
        islands += 1;
        expect(
          polygonArea(polygon),
          `floor ${floor.level} island`,
        ).toBeGreaterThanOrEqual(MIN_USABLE_PLATE_AREA_M2);
      }
    }
    // The regression needs split floors to exist, or it proves nothing.
    expect(islands).toBeGreaterThan(scheme!.floors.length);
    // The split is reported, not left for the reader to find in the plan.
    const separated = scheme!.findings.find(finding => finding.id === 'plate-separated');
    expect(separated).toBeDefined();
    expect(separated!.status).toBe('unknown');
    expect(separated!.measured).toBe(2);
    expect(separated!.explanation).toContain('From level');
    expect(separated!.explanation).toContain(`${MIN_USABLE_PLATE_AREA_M2} m²`);
  });
});
