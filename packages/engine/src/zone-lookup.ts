import type { Bounds2, Point2, Polygon2, RuleProfile, ZonedPlanArea } from '@sitelens/domain';
import {
  boundsMinDistance,
  boundsOverlap,
  intersectPolygons,
  pointToSegmentDistance,
  polygonArea,
  polygonBounds,
} from './geometry';

const zoneBoundsCache = new WeakMap<ZonedPlanArea, Bounds2 | null>();

function getZoneBounds(zone: ZonedPlanArea): Bounds2 | null {
  if (zoneBoundsCache.has(zone)) return zoneBoundsCache.get(zone) ?? null;
  const bounds = polygonBounds(zone.rings);
  zoneBoundsCache.set(zone, bounds);
  return bounds;
}

/**
 * Plot-to-zone resolution against the cached published plan polygons carried
 * inside a rule profile. The plot polygon is tested against the zone polygons,
 * never only its centroid: a plot that straddles zones must not silently take
 * one zone's numbers.
 */

/** A plot this close to a zone edge is flagged: at that distance the published
 * polygon's own mapping precision can decide the zone a surveyed parcel falls in. */
export const ZONE_BOUNDARY_CAUTION_M = 10;
/** Below this intersection area a mere clipping sliver does not count as "touching" a zone. */
const MIN_OVERLAP_AREA_M2 = 1;
/** Clipping snaps coordinates to the millimetre, so the intersection area can
 * differ from the raw plot area by a few square centimetres. A difference that
 * small is rounding, not uncovered ground. */
const UNCOVERED_SLIVER_EPS_M2 = 0.5;
const UNCOVERED_FRACTION_EPS = 1e-9;
const FRAME_MISMATCH_DEG_EPS = 1e-6;

export interface ZoneOverlap {
  zone: ZonedPlanArea;
  areaM2: number;
  fraction: number;
}

export interface BoundaryProximity {
  /** Shortest distance from any plot vertex to the nearest other-zone or frame edge, in metres. */
  distanceM: number;
  /** Zone code approached, or 'cached-fixture-edge' when the near edge is the extract boundary. */
  toward: string;
  note: string;
}

export type ZoneResolution =
  /** The profile carries no published plan polygons; caller keeps its own numbers. */
  | { kind: 'not-applicable' }
  /** No cached plan polygon covers any part of the plot. Zone unknown. */
  | { kind: 'unknown'; uncoveredAreaM2: number; uncoveredFraction: number }
  /** The whole plot sits inside one zone. */
  | {
      kind: 'single';
      zone: ZonedPlanArea;
      areaM2: number;
      fraction: number;
      nearBoundary: BoundaryProximity | null;
    }
  /** The plot touches several zones, or one zone plus uncovered ground. */
  | {
      kind: 'straddling';
      overlaps: ZoneOverlap[];
      uncoveredAreaM2: number;
      uncoveredFraction: number;
      /** Applies to all of the plot, by the strictest-first rule documented in the finding. */
      strictest: ZonedPlanArea;
      nearBoundary: BoundaryProximity | null;
    };

function distanceToRings(point: Point2, polygons: readonly Polygon2[]): number {
  let minimum = Infinity;
  for (const polygon of polygons) {
    const rings = [polygon.outer, ...polygon.holes];
    for (const ring of rings) {
      for (let index = 0; index < ring.length; index += 1) {
        const a = ring[index];
        const b = ring[(index + 1) % ring.length];
        if (!a || !b) continue;
        minimum = Math.min(minimum, pointToSegmentDistance(point, a, b));
      }
    }
  }
  return minimum;
}

function distanceToFrame(point: Point2, bounds: Bounds2): number {
  const corners: Point2[] = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];
  let minimum = Infinity;
  for (let index = 0; index < corners.length; index += 1) {
    const start = corners[index];
    const end = corners[(index + 1) % corners.length];
    if (start && end) minimum = Math.min(minimum, pointToSegmentDistance(point, start, end));
  }
  return minimum;
}

function plotVertices(plot: Polygon2): Point2[] {
  return [plot.outer, ...plot.holes].flat();
}

/**
 * Strictest-first order between zones: lowest FAR, then highest OSR, then
 * lowest height cap. Deterministic, and the caller says in the finding text
 * which zone was applied and why.
 */
export function strictestOf(zones: readonly ZonedPlanArea[]): ZonedPlanArea {
  const ordered = [...zones].sort((left, right) => {
    if (left.farMax !== right.farMax) return left.farMax - right.farMax;
    if (left.osrMinPercent !== right.osrMinPercent) return right.osrMinPercent - left.osrMinPercent;
    const leftHeight = left.maxHeightM ?? Infinity;
    const rightHeight = right.maxHeightM ?? Infinity;
    return leftHeight - rightHeight;
  });
  const strictest = ordered[0];
  if (!strictest) throw new Error('strictestOf needs at least one zone.');
  return strictest;
}

/** Whether the cached zone rings use the same site origin as this scenario. */
export function frameCheck(rules: RuleProfile, origin: readonly [number, number]): boolean {
  const frame = rules.zoneFrame;
  if (!frame) return false;
  return (
    Math.abs(frame.origin[0] - origin[0]) <= FRAME_MISMATCH_DEG_EPS &&
    Math.abs(frame.origin[1] - origin[1]) <= FRAME_MISMATCH_DEG_EPS
  );
}

/**
 * Resolve which cached zone, if any, the plot lies in. Rings are local metres
 * in the rule profile's zoneFrame, so the caller must project the plot into
 * the same frame (the engine does, against the scenario origin). The caller
 * computes frameMatches via exported frameCheck and passes it here.
 */
export function resolvePlotZone(input: {
  plot: Polygon2;
  plotAreaM2: number;
  rules: RuleProfile;
  frameMatches?: boolean;
}): ZoneResolution {
  const { plot, plotAreaM2, rules } = input;
  if (!rules.zoneAreas || rules.zoneAreas.length === 0) return { kind: 'not-applicable' };
  if (rules.zoneDetermination?.method !== 'official-plan') return { kind: 'not-applicable' };
  // A frame mismatch means the rings were built against a different origin;
  // looking up in the wrong frame would attribute zones falsely, so it is not
  // attempted and the caller reports the mismatch.
  if (input.frameMatches === false) return { kind: 'not-applicable' };
  const overlaps: ZoneOverlap[] = [];
  let coveredAreaM2 = 0;
  const plotBox = polygonBounds([plot]);
  for (const zone of rules.zoneAreas) {
    const zoneBox = getZoneBounds(zone);
    if (plotBox && zoneBox && !boundsOverlap(plotBox, zoneBox)) continue;
    const intersection = intersectPolygons([plot], zone.rings);
    const areaM2 = intersection.reduce((sum, polygon) => sum + polygonArea(polygon), 0);
    if (areaM2 > MIN_OVERLAP_AREA_M2) {
      overlaps.push({ zone, areaM2, fraction: areaM2 / plotAreaM2 });
      coveredAreaM2 += areaM2;
    }
  }
  const rawUncoveredAreaM2 = Math.max(0, plotAreaM2 - coveredAreaM2);
  const meaningfulUncovered = rawUncoveredAreaM2 > UNCOVERED_SLIVER_EPS_M2;
  const uncoveredAreaM2 = meaningfulUncovered ? rawUncoveredAreaM2 : 0;
  const uncoveredFraction = uncoveredAreaM2 / Math.max(plotAreaM2, 1e-9);
  const touchedZones = overlaps.map((overlap) => overlap.zone);
  const nearBoundary = proximity(plot, rules, touchedZones);
  if (overlaps.length === 0) {
    return { kind: 'unknown', uncoveredAreaM2, uncoveredFraction };
  }
  if (overlaps.length === 1 && uncoveredFraction <= UNCOVERED_FRACTION_EPS) {
    const only = overlaps[0];
    if (!only) return { kind: 'unknown', uncoveredAreaM2, uncoveredFraction };
    return {
      kind: 'single',
      zone: only.zone,
      areaM2: only.areaM2,
      fraction: only.fraction,
      nearBoundary,
    };
  }
  return {
    kind: 'straddling',
    overlaps,
    uncoveredAreaM2,
    uncoveredFraction,
    strictest: strictestOf(touchedZones),
    nearBoundary,
  };
}

function proximity(
  plot: Polygon2,
  rules: RuleProfile,
  containingZones: readonly ZonedPlanArea[],
): BoundaryProximity | null {
  const frame = rules.zoneFrame;
  if (!frame) return null;
  const others = (rules.zoneAreas ?? []).filter((zone) => !containingZones.includes(zone));
  let best: BoundaryProximity | null = null;
  for (const vertex of plotVertices(plot)) {
    for (const zone of others) {
      const zoneBox = getZoneBounds(zone);
      if (zoneBox) {
        const lowerBound = boundsMinDistance(vertex, zoneBox);
        if (lowerBound > ZONE_BOUNDARY_CAUTION_M) continue;
        if (best && lowerBound >= best.distanceM) continue;
      }
      const distance = distanceToRings(vertex, zone.rings);
      best = nearer(best, {
        distanceM: distance,
        toward: zone.zoneCode,
        note: `the plot comes within ${Math.round(distance)} m of the ${zone.zoneCode} boundary; at that distance the published polygon precision can decide the zone a surveyed parcel falls in`,
      });
    }
    const frameDistance = distanceToFrame(vertex, frame.bounds);
    best = nearer(best, {
      distanceM: frameDistance,
      toward: 'cached-fixture-edge',
      note: `the plot comes within ${Math.round(frameDistance)} m of the cached plan extract edge; the plan beyond the cached bbox was not queried`,
    });
  }
  if (best && best.distanceM <= ZONE_BOUNDARY_CAUTION_M) return best;
  return null;
}

function nearer(current: BoundaryProximity | null, candidate: BoundaryProximity): BoundaryProximity | null {
  if (!current || candidate.distanceM < current.distanceM) return candidate;
  return current;
}

/**
 * The zone figures the assessment must apply, with the movement label the
 * finding text reports: 'none' when the profile's own fields stand, 'resolved'
 * when the plan zone replaces them, 'strictest' when a straddle applied the
 * hardest touched zone, and 'fallback' when nothing covered the plot.
 */
export function effectiveZoneNumbers(input: {
  rules: RuleProfile;
  resolution: ZoneResolution;
}): { farMax: number; osrMinPercent: number; absoluteHeightM: number | null; zone: ZonedPlanArea | null; applied: 'none' | 'resolved' | 'strictest' | 'fallback' } {
  const { rules, resolution } = input;
  if (resolution.kind === 'single') {
    return {
      farMax: resolution.zone.farMax,
      osrMinPercent: resolution.zone.osrMinPercent,
      absoluteHeightM: resolution.zone.maxHeightM,
      zone: resolution.zone,
      applied: 'resolved',
    };
  }
  if (resolution.kind === 'straddling') {
    return {
      farMax: resolution.strictest.farMax,
      osrMinPercent: resolution.strictest.osrMinPercent,
      absoluteHeightM: resolution.strictest.maxHeightM,
      zone: resolution.strictest,
      applied: 'strictest',
    };
  }
  const fallback = rules.zoneDetermination?.fallback;
  if (resolution.kind === 'unknown' && fallback) {
    return {
      farMax: fallback.farMax,
      osrMinPercent: fallback.osrMinPercent,
      absoluteHeightM: fallback.absoluteHeightM,
      zone: null,
      applied: 'fallback',
    };
  }
  return {
    farMax: rules.farMax,
    osrMinPercent: rules.osrMinPercent,
    absoluteHeightM: rules.absoluteHeightM,
    zone: null,
    applied: 'none',
  };
}
