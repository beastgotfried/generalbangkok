import { describe, expect, it } from 'vitest';
import { referenceRules, siteContext } from '@sitelens/data';
import type { Point2, Scenario } from '@sitelens/domain';
import { evaluateScenario } from './evaluate';
import { polygonsArea } from './geometry';
import { breakdownUsableArea, type UsableAreaBreakdown, type UsableAreaRegion } from './usable-area';
import { makeScenario, rectangle } from './test-fixtures';

function breakdownFor(scenario: Scenario): UsableAreaBreakdown {
  const result = breakdownUsableArea(scenario);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return result.breakdown;
}

function region(ids: readonly UsableAreaRegion[], id: UsableAreaRegion['id']): UsableAreaRegion {
  const found = ids.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing region ${id}`);
  return found;
}

function sumOf(regions: readonly UsableAreaRegion[]): number {
  return regions.reduce((sum, entry) => sum + entry.areaM2, 0);
}

function makeShippedStudy(): Scenario {
  const preset = siteContext.presets[0]!;
  return {
    schemaVersion: 1,
    id: preset.id,
    siteId: siteContext.id,
    origin: siteContext.origin,
    plot: preset.ring,
    plotEvidence: 'assumed',
    zoneEvidence: 'unknown',
    road: { ...preset.road },
    program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6 },
    rules: referenceRules,
  };
}

describe('usable-area breakdown', () => {
  it('splits the shipped Silom study into regions that sum exactly to the plot area', () => {
    const scenario = makeShippedStudy();
    const assessment = evaluateScenario(scenario);
    const breakdown = breakdownFor(scenario);

    // The product promise: the column adds up to the published plot area.
    expect(Math.abs(sumOf(breakdown.regions) - breakdown.plotAreaM2)).toBeLessThan(1e-6);
    expect(breakdown.plotAreaM2).toBeGreaterThan(2699);
    expect(breakdown.plotAreaM2).toBeLessThan(2701);
    // Every row carries its rule, its cause and a citable source id.
    for (const entry of breakdown.regions) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.cause.length).toBeGreaterThan(0);
      expect(entry.sourceIds.length).toBeGreaterThan(0);
    }
    // The bar's net buildable is the number the assessment already publishes.
    expect(region(breakdown.regions, 'buildable').areaM2).toBeCloseTo(polygonsArea(assessment.buildable), 6);
    // The shipped study sits clear of the road corridor: the road rows exist
    // but take nothing, which the panel must be able to drop without a sliver.
    expect(region(breakdown.regions, 'road-reserve').areaM2).toBe(0);
    expect(region(breakdown.regions, 'road-setback').areaM2).toBe(0);
    expect(region(breakdown.regions, 'side-setback').areaM2).toBeGreaterThan(590);
    expect(region(breakdown.regions, 'side-setback').areaM2).toBeLessThan(596);
    // Percentages reconcile to the plot too.
    const percentSum = breakdown.regions.reduce((sum, entry) => sum + entry.percentOfPlot, 0);
    expect(Math.abs(percentSum - 100)).toBeLessThan(1e-6);
  });

  it('reconciles a concave L-shaped plot with the road reserve and band present', () => {
    const lShape: Point2[] = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 30, y: 20 },
      { x: 30, y: 50 },
      { x: 0, y: 50 },
    ];
    // The plot edge sits on the centreline, so the reserve and the band both
    // bite, and their shared lines are exercised at the seam.
    const scenario = makeScenario({
      plotLocal: lShape,
      road: { a: { x: -20, y: 0 }, b: { x: 120, y: 0 }, widthM: 12 },
      rules: { sideSetbackM: 1 },
    });
    const assessment = evaluateScenario(scenario);
    const breakdown = breakdownFor(scenario);

    expect(assessment.verdict).not.toBe('infeasible');
    expect(Math.abs(sumOf(breakdown.regions) - breakdown.plotAreaM2)).toBeLessThan(1e-6);
    // Hand-checkable strips: half the 12 m road is 6 m deep across the full
    // 60 m frontage, then the band runs from 6 m to the 7.2 m front line.
    expect(region(breakdown.regions, 'road-reserve').areaM2).toBeCloseTo(360, 3);
    expect(region(breakdown.regions, 'road-setback').areaM2).toBeCloseTo(72, 3);
    expect(region(breakdown.regions, 'buildable').areaM2).toBeCloseTo(polygonsArea(assessment.buildable), 6);
    // The frontage seam between the engine cut and the band cut can leave a
    // sub-display residue; it must be carried by the remainder row, not lost.
    expect(Math.abs(region(breakdown.regions, 'remainder').areaM2)).toBeLessThan(0.05);
  });

  it('reconciles a six-point concave ring whose notch steps through the road band', () => {
    const notched: Point2[] = [
      { x: 0, y: 3 },
      { x: 70, y: 3 },
      { x: 70, y: 55 },
      { x: 30, y: 55 },
      { x: 30, y: 6.6 },
      { x: 0, y: 6.6 },
    ];
    // Hand-checkable strips. The ring is a 70x52 block with a 30x48.4 notch
    // cut out of the west top, whose floor at y = 6.6 runs through the band:
    // the bottom bar is 3 m of reserve over the full 70 m width (210), and
    // the band is 70 m wide below the floor and 40 m above it, so
    // 70x0.6 + 40x0.6 = 66.
    const scenario = makeScenario({
      plotLocal: notched,
      road: { a: { x: -20, y: 0 }, b: { x: 120, y: 0 }, widthM: 12 },
      rules: { sideSetbackM: 2 },
    });
    const assessment = evaluateScenario(scenario);
    const breakdown = breakdownFor(scenario);

    expect(Math.abs(sumOf(breakdown.regions) - breakdown.plotAreaM2)).toBeLessThan(1e-6);
    expect(region(breakdown.regions, 'road-reserve').areaM2).toBeCloseTo(210, 3);
    expect(region(breakdown.regions, 'road-setback').areaM2).toBeCloseTo(66, 3);
    expect(region(breakdown.regions, 'buildable').areaM2).toBeCloseTo(polygonsArea(assessment.buildable), 6);
    expect(Math.abs(region(breakdown.regions, 'remainder').areaM2)).toBeLessThan(0.05);
  });

  it('keeps zero setback and no road overlap regions empty and still reconciles', () => {
    // A zero side setback and a plot clear of the road corridor must leave the
    // named takers empty, with the whole plot in the buildable row.
    const scenario = makeScenario({
      plotLocal: rectangle(100, 80),
      rules: { sideSetbackM: 0 },
    });
    const assessment = evaluateScenario(scenario);
    const breakdown = breakdownFor(scenario);

    expect(Math.abs(sumOf(breakdown.regions) - breakdown.plotAreaM2)).toBeLessThan(1e-6);
    const buildable = region(breakdown.regions, 'buildable');
    expect(buildable.areaM2).toBeCloseTo(8000, 1);
    expect(buildable.areaM2).toBeCloseTo(polygonsArea(assessment.buildable), 6);
    expect(region(breakdown.regions, 'side-setback').areaM2).toBe(0);
    expect(region(breakdown.regions, 'side-setback').polygons).toHaveLength(0);
    expect(region(breakdown.regions, 'road-reserve').areaM2).toBe(0);
    expect(region(breakdown.regions, 'road-setback').areaM2).toBe(0);
  });

  it('hand-checks a clear rectangular plot: setback ring and buildable core sum exactly', () => {
    // No road influence at all: offsetting the 100x80 rectangle by 2 m leaves
    // a 96x76 core, so the setback ring is 8000 - 7296 = 704 m2.
    const scenario = makeScenario({
      plotLocal: rectangle(100, 80),
      road: { a: { x: -20, y: -100 }, b: { x: 120, y: -100 }, widthM: 12 },
      rules: { sideSetbackM: 2 },
    });
    const breakdown = breakdownFor(scenario);

    expect(Math.abs(sumOf(breakdown.regions) - breakdown.plotAreaM2)).toBeLessThan(1e-6);
    // The areas are read off the snapped cut geometry, so the millimetre-gap
    // of the rectangular plot lands in the remainder row, not in the named
    // rows; the named rows stay within a square centimetre of the hand sum.
    expect(region(breakdown.regions, 'buildable').areaM2).toBeCloseTo(7296, 1);
    expect(region(breakdown.regions, 'side-setback').areaM2).toBeCloseTo(704, 1);
    expect(Math.abs(region(breakdown.regions, 'remainder').areaM2)).toBeLessThan(0.05);
    expect(region(breakdown.regions, 'road-reserve').areaM2).toBe(0);
    expect(region(breakdown.regions, 'road-setback').areaM2).toBe(0);
  });

  it('splits a disconnected buildable region without losing any plot area', () => {
    const dumbbell: Point2[] = [
      { x: 0, y: 40 },
      { x: 20, y: 40 },
      { x: 20, y: 31 },
      { x: 40, y: 31 },
      { x: 40, y: 40 },
      { x: 60, y: 40 },
      { x: 60, y: 20 },
      { x: 40, y: 20 },
      { x: 40, y: 29 },
      { x: 20, y: 29 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const scenario = makeScenario({
      plotLocal: dumbbell,
      road: { a: { x: -20, y: -100 }, b: { x: 120, y: -100 }, widthM: 12 },
      rules: { sideSetbackM: 2 },
    });
    const assessment = evaluateScenario(scenario);
    const buildableRegionCount = assessment.buildable.length;
    expect(buildableRegionCount).toBe(2);

    const breakdown = breakdownFor(scenario);
    expect(Math.abs(sumOf(breakdown.regions) - breakdown.plotAreaM2)).toBeLessThan(1e-6);
    expect(region(breakdown.regions, 'buildable').polygons).toHaveLength(2);
    expect(region(breakdown.regions, 'buildable').areaM2).toBeCloseTo(polygonsArea(assessment.buildable), 6);
  });

  it('rejects an invalid plot and a crossing road instead of inventing regions', () => {
    const bowTie: Point2[] = [
      { x: 0, y: 0 },
      { x: 40, y: 40 },
      { x: 40, y: 0 },
      { x: 0, y: 40 },
    ];
    const invalid = breakdownUsableArea(makeScenario({ plotLocal: bowTie }));
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.reason).toMatch(/not a valid simple polygon/i);

    const crossing = breakdownUsableArea(
      makeScenario({
        plotLocal: rectangle(100, 40, 0, -20),
        road: { a: { x: -20, y: 0 }, b: { x: 120, y: 0 }, widthM: 12 },
      }),
    );
    expect(crossing.ok).toBe(false);
    if (!crossing.ok) expect(crossing.reason).toMatch(/crosses the plot/i);
  });

  it('falls back to the rule profile when no individual source is declared', () => {
    const scenario = makeScenario();
    const declawed: Scenario = {
      ...scenario,
      rules: { ...scenario.rules, sources: [] },
    };
    const breakdown = breakdownFor(declawed);
    for (const entry of breakdown.regions) {
      expect(entry.sourceIds.length).toBeGreaterThan(0);
    }
    expect(region(breakdown.regions, 'buildable').sourceIds).toEqual(['engine:rule-profile']);
    expect(region(breakdown.regions, 'road-reserve').sourceIds).toEqual([
      'engine:road-frontage',
      'scenario:road',
    ]);
    expect(region(breakdown.regions, 'remainder').sourceIds).toEqual(['engine:geometry']);
  });
});
