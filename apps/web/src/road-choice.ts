import type { ContextRoad, RoadInput, LonLat } from '@sitelens/domain';

const supportedClasses = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street']);
const allowedAccessTags = new Set(['yes', 'permissive', 'designated']);

/** Candidate centerlines only. A matching tag never proves legal public access. */
export function isFrontageCandidate(road: ContextRoad): boolean {
  return !!road.highway && supportedClasses.has(road.highway)
    && (!road.access || allowedAccessTags.has(road.access));
}

export function chooseFacingRoad(previous: RoadInput, road: ContextRoad, a: LonLat, b: LonLat): RoadInput {
  return {
    a, b, name: road.name,
    // OSM width is cartographic context, never an automatically selected legal reserve.
    widthM: previous.widthM, evidence: 'assumed',
  };
}
