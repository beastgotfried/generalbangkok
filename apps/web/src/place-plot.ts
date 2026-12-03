import type { ContextRoad, LonLat, Point2, RoadInput, SiteContext } from '@sitelens/domain';
import { polygonArea, project, unproject } from '@sitelens/engine';
import { chooseFacingRoad, isFrontageCandidate } from './road-choice';

export type PlacementResult =
  | { ok: true; ring: LonLat[]; road: RoadInput; areaM2: number }
  | { ok: false; reason: string };

export interface PlacementRequest {
  /** The clicked point, storage coordinates. */
  at: LonLat;
  context: SiteContext;
  /**
   * The study keeps its reserve width when the facing segment changes, the
   * same policy the facing-road select applies, so placement never silently
   * restates a legal input the reader already set.
   */
  previousRoad: RoadInput;
}

export const NO_MAPPED_ROAD = 'No mapped road faces this spot. Move nearer a street and click again.';
export const ON_CARRIAGEWAY = 'This point is on the mapped carriageway. A plot must sit on one side of the street; click beside it.';
export const NO_ROOM_IN_CONTEXT = 'A plot of this size does not fit inside the mapped coverage here. Click nearer the middle of the study area.';

/** Beyond this the plan is inventing frontage the map does not show. */
const MAX_ROAD_SEARCH_M = 150;
/**
 * The front edge clears the half-reserve by this much, so the placed plot
 * stays off the carriageway, not merely off the centreline, and the road
 * reserve overlap check passes instead of reading "unknown".
 */
const FRONTAGE_CLEARANCE_M = 1.5;
/** A centred placement only when the centreline clears the plot by this much. */
const CENTRELINE_MARGIN_M = 0.5;
/** For a context snapshot whose example plots are missing; placement still works. */
const FALLBACK_AREA_M2 = 1600;

/**
 * Median area of the example plots, in local metres. The upper-middle value
 * is used for an even list, so the placed plot starts life near the examples
 * the reader already trusts rather than at an arbitrary size the engine may
 * fail outright.
 */
export function medianPresetAreaM2(context: Pick<SiteContext, 'presets'>, origin: LonLat): number {
  const areas = context.presets
    .map(preset => Math.abs(polygonArea({ outer: preset.ring.map(point => project(point, origin)), holes: [] })))
    .filter(area => Number.isFinite(area) && area > 0)
    .sort((a, b) => a - b);
  if (areas.length === 0) return FALLBACK_AREA_M2;
  return areas[Math.floor(areas.length / 2)]!;
}

interface RoadSegment {
  road: ContextRoad;
  from: LonLat;
  to: LonLat;
  distanceM: number;
}

function nearestFrontageSegment(click: Point2, context: SiteContext): RoadSegment | null {
  let best: RoadSegment | null = null;
  for (const road of context.roads) {
    if (!isFrontageCandidate(road)) continue;
    for (let index = 1; index < road.line.length; index++) {
      const from = project(road.line[index - 1]!, context.origin);
      const to = project(road.line[index]!, context.origin);
      const lengthSquared = (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
      if (lengthSquared < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((click.x - from.x) * (to.x - from.x) + (click.y - from.y) * (to.y - from.y)) / lengthSquared));
      const distanceM = Math.hypot(click.x - from.x - t * (to.x - from.x), click.y - from.y - t * (to.y - from.y));
      if (!best || distanceM < best.distanceM) best = { road, from: road.line[index - 1]!, to: road.line[index]!, distanceM };
    }
  }
  return best;
}

/** Four corners of the road-oriented rectangle around `base`, in ring order. */
function rectangleRing(base: Point2, along: Point2, normal: Point2, half: number, frontFromCentrelineM: number): Point2[] {
  const corners = [
    { x: base.x + along.x * half + normal.x * frontFromCentrelineM, y: base.y + along.y * half + normal.y * frontFromCentrelineM },
    { x: base.x - along.x * half + normal.x * frontFromCentrelineM, y: base.y - along.y * half + normal.y * frontFromCentrelineM },
    { x: base.x - along.x * half + normal.x * (frontFromCentrelineM + 2 * half), y: base.y - along.y * half + normal.y * (frontFromCentrelineM + 2 * half) },
    { x: base.x + along.x * half + normal.x * (frontFromCentrelineM + 2 * half), y: base.y + along.y * half + normal.y * (frontFromCentrelineM + 2 * half) },
  ];
  // Winding depends on which side of the road the click chose; keep the ring
  // consistently counter-clockwise so editors number the vertices in order.
  return polygonArea({ outer: corners, holes: [] }) < 0 ? corners.reverse() : corners;
}

/**
 * A starting boundary for one clicked point: a square of the median example
 * plot area, with its front edge parallel to the nearest mapped road, so the
 * frontage faces the street the way a real parcel does. The plot always sits
 * on the side of the road the click was on, and the click always lands inside
 * it. When a centred placement would let the straight facing centreline cross
 * the plot, the plot slides back to the reserve edge; a click inside the
 * carriageway itself is refused, and so is a click whose plot would leave the
 * mapped coverage. Nothing is placed on refusal: a study that silently fails
 * is the worst outcome.
 */
export function placePlot(request: PlacementRequest): PlacementResult {
  const { at, context, previousRoad } = request;
  const origin = context.origin;
  const click = project(at, origin);
  const targetAreaM2 = medianPresetAreaM2(context, origin);
  const half = Math.sqrt(targetAreaM2) / 2;
  const nearest = nearestFrontageSegment(click, context);
  if (!nearest || nearest.distanceM > MAX_ROAD_SEARCH_M) return { ok: false, reason: NO_MAPPED_ROAD };

  const a = project(nearest.from, origin);
  const b = project(nearest.to, origin);
  const lengthM = Math.hypot(b.x - a.x, b.y - a.y);
  const along = { x: (b.x - a.x) / lengthM, y: (b.y - a.y) / lengthM };
  const leftNormal = { x: -along.y, y: along.x };
  const signed = (click.x - a.x) * leftNormal.x + (click.y - a.y) * leftNormal.y;
  // The click's own side; a click on the far side of the road places there
  // rather than assuming one face of the street.
  const normal = signed >= 0 ? leftNormal : { x: -leftNormal.x, y: -leftNormal.y };
  const distanceToCentrelineM = Math.abs(signed);
  const alongM = Math.max(0, Math.min(lengthM, (click.x - a.x) * along.x + (click.y - a.y) * along.y));
  const base = { x: a.x + along.x * alongM, y: a.y + along.y * alongM };
  const reserveClearanceM = previousRoad.widthM / 2 + FRONTAGE_CLEARANCE_M;
  // Centred first because it keeps the click in the middle of the plot; the
  // slide to the reserve edge is the fallback for a click between the road
  // and the depth the centred square needs.
  const fronts: number[] = [];
  if (distanceToCentrelineM >= half + CENTRELINE_MARGIN_M) fronts.push(distanceToCentrelineM - half);
  if (distanceToCentrelineM >= reserveClearanceM) fronts.push(reserveClearanceM);

  const withinCoverage = (corner: LonLat) =>
    corner[0] >= context.bbox[0] && corner[0] <= context.bbox[2] && corner[1] >= context.bbox[1] && corner[1] <= context.bbox[3];
  for (const frontM of fronts) {
    const ring = rectangleRing(base, along, normal, half, frontM).map(corner => unproject(corner, origin));
    if (ring.every(withinCoverage)) {
      return {
        ok: true,
        ring,
        areaM2: targetAreaM2,
        road: chooseFacingRoad(previousRoad, nearest.road, nearest.from, nearest.to),
      };
    }
  }
  if (fronts.length === 0) return { ok: false, reason: ON_CARRIAGEWAY };
  return { ok: false, reason: NO_ROOM_IN_CONTEXT };
}
