import { describe, expect, it } from 'vitest';
import { referenceRules, siteContext } from '@sitelens/data';
import { evaluateScenario, polygonArea, project } from '@sitelens/engine';
import type { LonLat, PlotPreset, RoadInput, SiteContext } from '@sitelens/domain';
import { at, testContext, testRoad } from './test-fixtures';
import {
  medianPresetAreaM2, NO_MAPPED_ROAD, NO_ROOM_IN_CONTEXT, ON_CARRIAGEWAY, placePlot,
} from './place-plot';

/**
 * A synthetic context on the test grid puts the road at a known metre
 * position, so refusal bands and slide distances can be checked by hand:
 * one grid unit is about 10 m, the fallback plot is a 40 m square.
 */
const previousRoad: RoadInput = { a: at(-10, 0), b: at(10, 0), widthM: 12, evidence: 'assumed', name: 'Previous road' };
const eastWestRoad = () => testRoad('way/ew', 'primary', [at(-15, 0), at(15, 0)]);
const gridContext = (roads = [eastWestRoad()]): SiteContext => testContext([], roads);

const preset = (id: string, ring: LonLat[]): PlotPreset => ({
  id, name: id, ring, road: previousRoad,
  provenance: { sourceId: 'test-source', method: 'synthetic', evidence: 'assumed', note: 'test preset' },
});

/** Ray-cast containment for a convex, axis-aligned-under-test rectangle. */
function contains(ring: LonLat[], origin: LonLat, point: LonLat): boolean {
  const p = project(point, origin);
  const corners = ring.map(corner => project(corner, origin));
  let winding = 0;
  for (let index = 0; index < corners.length; index++) {
    const a = corners[index]!;
    const b = corners[(index + 1) % corners.length]!;
    if ((a.y <= p.y) !== (b.y <= p.y)) {
      const crossing = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (crossing > p.x) winding += a.y < b.y ? 1 : -1;
    }
  }
  return winding !== 0;
}

/** Signed distance from the infinite line through the road segment, metres. */
function signedRoadDistance(context: SiteContext, road: LonLat[], point: LonLat): number {
  const a = project(road[0]!, context.origin);
  const b = project(road[1]!, context.origin);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const left = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  const p = project(point, context.origin);
  return (p.x - a.x) * left.x + (p.y - a.y) * left.y;
}

describe('medianPresetAreaM2', () => {
  it('uses the middle example plot area of the shipped Silom context', () => {
    const areas = siteContext.presets
      .map(preset => Math.abs(polygonArea({ outer: preset.ring.map(point => project(point, siteContext.origin)), holes: [] })))
      .sort((a, b) => a - b);
    expect(medianPresetAreaM2(siteContext, siteContext.origin)).toBeCloseTo(areas[Math.floor(areas.length / 2)]!, 0);
    // The three shipped examples are 1152, 2328 and 2700 m2; the median is
    // 2328 m2, so a placed plot starts life between the examples.
    expect(medianPresetAreaM2(siteContext, siteContext.origin)).toBeGreaterThan(2000);
    expect(medianPresetAreaM2(siteContext, siteContext.origin)).toBeLessThan(3000);
    expect(medianPresetAreaM2(siteContext, siteContext.origin)).toBeCloseTo(2328, -1);
  });

  it('falls back to a workable area when the context has no example plots', () => {
    expect(medianPresetAreaM2(gridContext(), gridContext().origin)).toBeCloseTo(1600, 0);
  });
});

describe('placePlot', () => {
  it('places a road-parallel square of median-preset area around a click beside a straight road', () => {
    const context = gridContext();
    const result = placePlot({ at: at(6, 8), context, previousRoad });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // A 40 m square at the fallback area: four ordered corners, all inside
    // the mapped coverage, with the click inside the plot.
    expect(result.ring).toHaveLength(4);
    const corners = result.ring.map(corner => project(corner, context.origin));
    expect(Math.abs(polygonArea({ outer: corners, holes: [] }))).toBeCloseTo(1600, -1);
    expect(result.ring.every(p => p[0] >= context.bbox[0] && p[0] <= context.bbox[2] && p[1] >= context.bbox[1] && p[1] <= context.bbox[3])).toBe(true);
    expect(contains(result.ring, context.origin, at(6, 8))).toBe(true);
    // Frontage faces the street: every edge runs along or across the
    // projected road direction, so one edge holds the frontage parallel to
    // the carriageway.
    const roadEnd = project(at(15, 0), context.origin);
    const roadStart = project(at(-15, 0), context.origin);
    const roadAngle = Math.atan2(roadEnd.y - roadStart.y, roadEnd.x - roadStart.x);
    for (let index = 0; index < corners.length; index++) {
      const edge = { x: corners[(index + 1) % corners.length]!.x - corners[index]!.x, y: corners[(index + 1) % corners.length]!.y - corners[index]!.y };
      const angle = Math.atan2(edge.y, edge.x) - roadAngle;
      const straight = Math.abs(angle) % (Math.PI / 2);
      expect(Math.min(straight, Math.PI / 2 - straight)).toBeLessThan(1e-6);
    }
    // The whole plot sits on the click's side of the road, clear of the line.
    const road = [at(-15, 0), at(15, 0)];
    for (const corner of result.ring) expect(signedRoadDistance(context, road, corner)).toBeGreaterThan(0);
    // The facing road is the mapped segment, and the reserve width is kept.
    expect(result.road.name).toBe('primary way/ew');
    expect(result.road.a).toEqual(at(-15, 0));
    expect(result.road.b).toEqual(at(15, 0));
    expect(result.road.widthM).toBe(previousRoad.widthM);
    expect(result.road.evidence).toBe('assumed');
  });

  it('slides the plot behind the reserve edge when the click sits close to the road', () => {
    const context = gridContext();
    // About 10 m from the centreline: inside the 12 m half-reserve plus
    // clearance (7.5 m to cross, 20.5 m to centre), so only the slide fits.
    const result = placePlot({ at: at(5, 1), context, previousRoad });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const road = [at(-15, 0), at(15, 0)];
    const distances = result.ring.map(corner => signedRoadDistance(context, road, corner));
    // Front edge at the half-reserve plus clearance, back edge one side deeper.
    expect(Math.min(...distances)).toBeCloseTo(previousRoad.widthM / 2 + 1.5, -3);
    expect(Math.max(...distances)).toBeCloseTo(previousRoad.widthM / 2 + 1.5 + 40, 0);
    expect(contains(result.ring, context.origin, at(5, 1))).toBe(true);
    const corners = result.ring.map(corner => project(corner, context.origin));
    expect(Math.abs(polygonArea({ outer: corners, holes: [] }))).toBeCloseTo(1600, -1);
  });

  it('refuses a click on the carriageway and places nothing', () => {
    const context = gridContext();
    const onTheLine = placePlot({ at: at(5, 0), context, previousRoad });
    expect(onTheLine).toEqual({ ok: false, reason: ON_CARRIAGEWAY });
    // Still refused just off the centreline, inside the half-reserve plus clearance.
    const inTheReserve = placePlot({ at: at(5, 0.5), context, previousRoad });
    expect(inTheReserve).toEqual({ ok: false, reason: ON_CARRIAGEWAY });
  });

  it('refuses a click whose plot would leave the mapped coverage', () => {
    // South edge of the context at about -12 m: the slide leaves the plot
    // spanning [-7.5 m, -47.5 m], which exits the coverage, and the click at
    // 15 m from the road is too close to centre, so nothing fits and nothing
    // is placed.
    const context = {
      ...gridContext(),
      bbox: [at(-20, -1.2)[0], at(-20, -1.2)[1], at(20, 50)[0], at(20, 50)[1]],
    } as SiteContext;
    const result = placePlot({ at: at(5, -1.5), context, previousRoad });
    expect(result).toEqual({ ok: false, reason: NO_ROOM_IN_CONTEXT });
  });

  it('refuses when no frontage candidate road is mapped anywhere near', () => {
    // A footway never offers frontage, and a candidate 200 m away is beyond
    // the search; both must refuse rather than invent a facing road.
    const footway = testContext([], [testRoad('way/foot', 'footway', [at(-5, 0), at(5, 0)])]);
    expect(placePlot({ at: at(1, 1), context: footway, previousRoad })).toEqual({ ok: false, reason: NO_MAPPED_ROAD });
    const distant = testContext([], [testRoad('way/far', 'primary', [at(-15, 20), at(15, 20)])]);
    expect(placePlot({ at: at(0, 0), context: distant, previousRoad })).toEqual({ ok: false, reason: NO_MAPPED_ROAD });
  });

  it('faces the nearest of two candidate roads, not merely the first', () => {
    // 60 m and 0 m from the origin: the click is 10 m from the nearer road,
    // and the plot depth reaches 47.5 m, so it clears the road behind it.
    // The neighbouring carriageway check is held separately below.
    const context = testContext([], [
      testRoad('way/a', 'primary', [at(-15, 0), at(15, 0)]),
      testRoad('way/b', 'primary', [at(-15, 6), at(15, 6)]),
    ]);
    const result = placePlot({ at: at(5, 5), context, previousRoad });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.road.name).toBe('primary way/b');
  });

  /*
   * A plot is four edges, and the three that face away from the clicked street
   * face whatever is next door. Checking only the front edge let the plan put a
   * parcel across the carriageway behind it and then model frontage on a road
   * the plot stood on top of.
   */
  it('refuses a plot that would cross another mapped carriageway, and names it', () => {
    // The facing road is at the origin and the next mapped road is 40 m
    // behind it, inside the 40 m plot depth: the plot would stand on it.
    const context = testContext([], [
      testRoad('way/a', 'primary', [at(-15, 0), at(15, 0)]),
      testRoad('way/adj', 'primary', [at(-15, 4), at(15, 4)]),
    ]);
    const result = placePlot({ at: at(5, 1), context, previousRoad });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The refusal names the street it reached, and separates the assumed
    // reserve from the mapped carriageway instead of blaming a survey.
    expect(result.reason).toContain('carriageway');
    expect(result.reason).toContain('primary way/adj');
    expect(result.reason).toMatch(/assumed/i);
  });

  it('ignores a narrow mapped lane that cannot be called a carriageway reserve', () => {
    // A 7 m display width is cartographic, not a surveyed reserve. Refusing a
    // placement beside every lane this district has would make placing useless.
    const context = testContext([], [
      testRoad('way/facing', 'primary', [at(-15, 0), at(15, 0)]),
      testRoad('way/lane', 'residential', [at(-15, 4), at(15, 4)], { widthM: 7 }),
    ]);
    const result = placePlot({ at: at(5, 1), context, previousRoad });
    expect(result.ok).toBe(true);
  });

  it('sizes the placed plot from the example medians when the context ships them', () => {
    const context = {
      ...gridContext(),
      presets: [
        preset('small', [at(-3, -3), at(3, -3), at(3, 3), at(-3, 3)]),
        preset('mid', [at(-4, -4), at(4, -4), at(4, 4), at(-4, 4)]),
        preset('large', [at(-5, -5), at(5, -5), at(5, 5), at(-5, 5)]),
      ],
    };
    const result = placePlot({ at: at(0, 8), context, previousRoad });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The mid preset is a 80 m square, so the placed square is 80 m on a side.
    const corners = result.ring.map(corner => project(corner, context.origin));
    expect(Math.abs(polygonArea({ outer: corners, holes: [] }))).toBeCloseTo(6400, -1);
  });
});

describe('placed plots and the engine', () => {
  it('a placement on the shipped context evaluates without a geometry or frontage failure', () => {
    // Centroid of the courtyard example, the most street-entangled preset:
    // if the placement survives evaluation there, the centering and slide
    // rules keep a placed plot clear of the facing centreline in general.
    const centroid = siteContext.presets[1]!.ring.reduce(
      (sum, p) => [sum[0] + p[0] / 8, sum[1] + p[1] / 8] as LonLat,
      [0, 0] as LonLat,
    );
    const result = placePlot({ at: centroid, context: siteContext, previousRoad: siteContext.presets[0]!.road });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const scenario = {
      schemaVersion: 1 as const,
      id: 'placed', siteId: siteContext.id, origin: siteContext.origin,
      plot: result.ring, plotEvidence: 'assumed' as const, zoneEvidence: 'unknown' as const,
      road: result.road,
      program: { use: 'condominium' as const, floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6 },
      rules: referenceRules,
    };
    const assessment = evaluateScenario(scenario);
    const critical = assessment.findings.filter(finding => finding.status === 'fail' && ['plot-validity', 'road-frontage', 'config-validity'].includes(finding.id));
    expect(critical).toEqual([]);
    expect(assessment.schemes.length).toBeGreaterThan(0);
    expect(assessment.plotAreaM2).toBeCloseTo(result.areaM2, -1);
  });
});
