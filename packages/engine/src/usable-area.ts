import type { Point2, Polygon2, Scenario } from '@sitelens/domain';
import {
  clipPolygonsByHalfPlane,
  differencePolygons,
  offsetPolygonInward,
  polygonArea,
  polygonsArea,
  normalizePolygon,
  validatePolygon,
} from './geometry';
import { project } from './projection';
import { makeRoadFrame } from './road';

/**
 * The plot decomposed into the regions each rule takes. The ledger sums to the
 * plot area exactly: a breakdown a reader cannot add up is worse than none.
 */
export const USABLE_REGION_IDS = [
  'buildable',
  'road-reserve',
  'road-setback',
  'side-setback',
  'remainder',
] as const;

export type UsableRegionId = (typeof USABLE_REGION_IDS)[number];

export interface UsableAreaRegion {
  readonly id: UsableRegionId;
  readonly label: string;
  /**
   * Exact ledger value in square metres. For every region except the
   * remainder this is the area of `polygons`. The remainder is the arithmetic
   * closure between the plot area and the named regions: the geometry helpers
   * hold every boolean cut to whole millimetres, so the cut regions tile the
   * millimetre-snapped plot and the sub-centimetre gap lives here, stated
   * rather than hidden inside another row.
   */
  readonly areaM2: number;
  readonly percentOfPlot: number;
  readonly polygons: Polygon2[];
  /** Plain-English cause, naming the rule that takes this land. */
  readonly cause: string;
  /** Source ids the cause can be cited against, as in a Finding. */
  readonly sourceIds: readonly string[];
}

export interface UsableAreaBreakdown {
  /** The plot area the row values are balanced against. */
  readonly plotAreaM2: number;
  /** Fixed display order: buildable, road reserve, road-front band, side setback, remainder. */
  readonly regions: readonly UsableAreaRegion[];
}

export type UsableAreaResult =
  | { readonly ok: true; readonly breakdown: UsableAreaBreakdown }
  | { readonly ok: false; readonly reason: string };

const SOURCE_GEOMETRY = 'engine:geometry';
const SOURCE_ROAD = 'engine:road-frontage';
const SOURCE_ROAD_INPUT = 'scenario:road';
const SOURCE_PROFILE_FALLBACK = 'engine:rule-profile';
const RULE_SOURCE_MR55 = 'mr55';
const RULE_SOURCE_BMA = 'bma-building-2544';

function format(value: number, decimals = 2): string {
  return value.toFixed(decimals);
}

/**
 * The same source selection evaluate.ts uses: preferred ids when the profile
 * declares them, then every declared source, then the profile fallback. This
 * keeps the bar's citations consistent with the findings beside it.
 */
function ruleSources(scenario: Scenario, ...preferredIds: string[]): string[] {
  const declared = Array.isArray(scenario.rules?.sources)
    ? scenario.rules.sources.map((source) => source.id).filter((id) => id.length > 0)
    : [];
  const available = new Set(declared);
  const matched = preferredIds.filter((id) => available.has(id));
  if (matched.length > 0) return matched;
  return declared.length > 0 ? declared : [SOURCE_PROFILE_FALLBACK];
}

function projectPlot(scenario: Scenario): { polygon: Polygon2 | null; reason: string | null } {
  const ring = scenario.plot;
  if (!Array.isArray(ring) || ring.length < 3) {
    return { polygon: null, reason: 'Plot must contain at least 3 longitude/latitude vertices.' };
  }
  const outer: Point2[] = [];
  for (let index = 0; index < ring.length; index += 1) {
    const point = ring[index];
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      return { polygon: null, reason: `Plot vertex ${index} is not a finite longitude/latitude pair.` };
    }
    try {
      outer.push(project(point, scenario.origin));
    } catch (error) {
      return {
        polygon: null,
        reason: error instanceof Error ? error.message : `Plot vertex ${index} could not be projected.`,
      };
    }
  }
  return { polygon: { outer, holes: [] }, reason: null };
}

interface NamedRegion {
  id: UsableRegionId;
  polygons: Polygon2[];
}

/**
 * Decompose a study boundary into the regions each setback rule takes.
 *
 * The buildable region repeats `buildBaseRegion` from evaluate.ts operation
 * for operation, so the bar's "net buildable" is the same number the
 * assessment publishes as "Buildable area after side and road setbacks".
 *
 * The road strips are cut from the full plot, and the side setback is the
 * offset loss minus the strips. The four named regions are pairwise disjoint
 * by construction, which is what lets every row claim its own rule.
 */
export function breakdownUsableArea(scenario: Scenario): UsableAreaResult {
  if (!scenario?.rules || !Number.isFinite(scenario.rules.sideSetbackM) || scenario.rules.sideSetbackM < 0) {
    return { ok: false, reason: 'The boundary setback must be a finite non-negative number of metres.' };
  }
  const projected = projectPlot(scenario);
  if (!projected.polygon) {
    return { ok: false, reason: projected.reason ?? 'Plot projection failed.' };
  }
  const plot = normalizePolygon(projected.polygon);
  const validation = validatePolygon(plot, { rejectCollinear: true, requirePositiveNetArea: true });
  if (!validation.valid) {
    return {
      ok: false,
      reason: `The plot ring is not a valid simple polygon: ${validation.reasons.join(' ')}`,
    };
  }
  const roadResult = makeRoadFrame(scenario.road.a, scenario.road.b, scenario.road.widthM, plot, scenario.origin);
  if (!roadResult.ok) {
    return { ok: false, reason: roadResult.reason };
  }
  const road = roadResult.frame;
  const sideSetbackM = scenario.rules.sideSetbackM;
  const plotAreaM2 = polygonArea(plot);

  // Same cut the assessment uses: inward offset first, then the road-front
  // half-plane at the road-band setback distance from the centreline.
  const offset = offsetPolygonInward([plot], sideSetbackM);
  const buildable = clipPolygonsByHalfPlane(offset, {
    point: road.a,
    normal: road.interiorNormal,
    minDistanceM: road.setbackFromCentrelineM,
  });

  const awayFromInterior = { x: -road.interiorNormal.x, y: -road.interiorNormal.y };
  const halfWidthM = road.widthM / 2;
  // The reserve strip and the front band are cut from the whole plot, even
  // where an offset corner already left that strip. A part of the land that
  // lies in the road corridor is taken by the corridor, not by the setback.
  const reserve = clipPolygonsByHalfPlane([plot], {
    point: road.a,
    normal: awayFromInterior,
    minDistanceM: -halfWidthM,
  });
  const frontSide = clipPolygonsByHalfPlane([plot], {
    point: road.a,
    normal: awayFromInterior,
    minDistanceM: -road.setbackFromCentrelineM,
  });
  // For every supported road band the reserve edge sits closer to the road
  // than the front line, so the band is exactly their difference.
  const roadSetbackBand = differencePolygons(frontSide, reserve);
  const offsetLoss = differencePolygons([plot], offset);
  const sideSetback = differencePolygons(offsetLoss, [...reserve, ...roadSetbackBand]);

  const named: NamedRegion[] = [
    { id: 'buildable', polygons: buildable },
    { id: 'road-reserve', polygons: reserve },
    { id: 'road-setback', polygons: roadSetbackBand },
    { id: 'side-setback', polygons: sideSetback },
  ];
  const namedAreaM2 = named.reduce((sum, region) => sum + polygonsArea(region.polygons), 0);
  const geometricRemainder = differencePolygons(
    [plot],
    named.flatMap((region) => region.polygons),
  );

  const landscapeRules = ruleSources(scenario, RULE_SOURCE_MR55, RULE_SOURCE_BMA);
  const remainderCause =
    'No single rule accounts for this residue. It is the closing difference between the plot area and the named regions, dominated by the whole-millimetre grid the geometry engine holds every boolean cut to, and it is stated rather than hidden in another row.';
  const details: Record<UsableRegionId, { label: string; cause: string; sourceIds: string[] }> = {
    // What is left after every carving rule. This is the row the rest of the
    // screen builds on, so it cites the same landscape rules.
    buildable: {
      label: 'Net buildable',
      cause: `What the setbacks do not take: the plot minus the road reserve, the ${format(
        road.setbackFromCentrelineM,
      )} m road-front line and the ${format(sideSetbackM)} m side setback. The engine fits massing inside this region.`,
      sourceIds: landscapeRules,
    },
    'road-reserve': {
      label: 'Road reserve',
      cause: `Lies within ${format(halfWidthM)} m of the modelled road centreline, inside the assumed ${format(
        scenario.road.widthM,
        1,
      )} m road reserve. The reserve edge is input geometry, not a surveyed boundary.`,
      sourceIds: [SOURCE_ROAD, SOURCE_ROAD_INPUT],
    },
    'road-setback': {
      label: 'Road-front setback',
      cause: `The road-front rule moves the buildable line to ${format(
        road.setbackFromCentrelineM,
      )} m from the centreline. This band runs from the reserve edge at ${format(
        halfWidthM,
      )} m to that line.`,
      sourceIds: landscapeRules,
    },
    'side-setback': {
      label: 'Side and rear setback',
      cause: `The ${format(
        sideSetbackM,
      )} m boundary setback strips this band along the land boundaries, counted only where the road reserve and the road-front band have not already taken it.`,
      sourceIds: landscapeRules,
    },
    remainder: {
      label: 'Unassigned remainder',
      cause: remainderCause,
      sourceIds: [SOURCE_GEOMETRY],
    },
  };
  const regions: UsableAreaRegion[] = named.map((region) => {
    const detail = details[region.id];
    const areaM2 = polygonsArea(region.polygons);
    return {
      id: region.id,
      label: detail.label,
      areaM2,
      percentOfPlot: (100 * areaM2) / plotAreaM2,
      polygons: region.polygons,
      cause: detail.cause,
      sourceIds: detail.sourceIds,
    };
  });
  // The named regions were cut on the millimetre grid, so their sum can sit a
  // few square centimetres away from the published plot area. The remainder
  // carries that gap as a ledger value rather than leaving the column broken.
  const remainderAreaM2 = plotAreaM2 - namedAreaM2;
  regions.push({
    id: 'remainder',
    label: details.remainder.label,
    areaM2: remainderAreaM2,
    percentOfPlot: (100 * remainderAreaM2) / plotAreaM2,
    polygons: geometricRemainder,
    cause: remainderCause,
    sourceIds: [SOURCE_GEOMETRY],
  });

  return {
    ok: true,
    breakdown: { plotAreaM2, regions },
  };
}
