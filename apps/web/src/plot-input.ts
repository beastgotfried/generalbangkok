import { polygonArea, project } from '@sitelens/engine';
import type {
  ContextBuilding, Evidence, LonLat, PlotPreset, Point2, Provenance, SiteContext,
} from '@sitelens/domain';

/** Geometry the user supplied rather than geometry we ingested from a source. */
export const USER_INPUT_SOURCE_ID = 'sitelens-user-input';

/** Where a study boundary came from. Geometric origin, never legal standing. */
export type PlotOrigin =
  | { kind: 'building-footprint'; buildingId: string; buildingName?: string }
  | { kind: 'preset'; presetId: string }
  | { kind: 'drawn' }
  | { kind: 'coordinates' };

export interface PlotCandidate {
  ring: LonLat[];
  areaM2: number;
  label: string;
  origin: PlotOrigin;
  /** Boundary evidence. A mapped footprint is still an assumed parcel. */
  evidence: Evidence;
  provenance: Provenance;
}

const toLocal = (ring: readonly LonLat[], origin: LonLat): Point2[] =>
  ring.map(point => project(point, origin));

/** Absolute ring area in square metres. Winding is not asserted. */
export function ringAreaM2(ring: readonly LonLat[], origin: LonLat): number {
  if (ring.length < 3) return 0;
  return Math.abs(polygonArea({ outer: toLocal(ring, origin), holes: [] }));
}

function pointInRing(point: Point2, ring: readonly Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > point.y !== b.y > point.y
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** True when the point is inside the outer ring and outside every hole. */
export function pointInBuilding(building: ContextBuilding, point: LonLat, origin: LonLat): boolean {
  const [outer, ...holes] = building.rings;
  if (!outer || outer.length < 3) return false;
  const local = project(point, origin);
  if (!pointInRing(local, toLocal(outer, origin))) return false;
  return !holes.some(hole => hole.length >= 3 && pointInRing(local, toLocal(hole, origin)));
}

/**
 * The smallest mapped footprint containing the point, so a courtyard building
 * inside a larger block wins over the block itself.
 */
export function buildingAt(context: SiteContext, point: LonLat): ContextBuilding | null {
  let best: ContextBuilding | null = null;
  let bestArea = Infinity;
  for (const building of context.buildings) {
    if (!pointInBuilding(building, point, context.origin)) continue;
    const area = ringAreaM2(building.rings[0] ?? [], context.origin);
    if (area > 0 && area < bestArea) {
      best = building;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Use a mapped building footprint as the study boundary. The geometry is
 * observed OSM data, but as a parcel it stays assumed: a footprint is not a
 * title boundary.
 */
export function plotFromBuilding(context: SiteContext, building: ContextBuilding): PlotCandidate {
  const ring = [...(building.rings[0] ?? [])];
  const holes = building.rings.length - 1;
  return {
    ring,
    areaM2: ringAreaM2(ring, context.origin),
    label: building.name ?? `Mapped footprint ${building.id}`,
    origin: {
      kind: 'building-footprint',
      buildingId: building.id,
      ...(building.name ? { buildingName: building.name } : {}),
    },
    evidence: 'assumed',
    provenance: {
      sourceId: building.provenance.sourceId,
      method: 'osm',
      evidence: 'assumed',
      note: `Study boundary taken from OSM building footprint ${building.id}. The footprint is observed map data, not a cadastral parcel, a title boundary, or a survey.${
        holes > 0 ? ` The footprint has ${holes} hole(s); a study boundary carries the outer ring only.` : ''
      }`,
    },
  };
}

/** Use one of the snapshot's synthetic study boundaries. */
export function plotFromPreset(context: SiteContext, preset: PlotPreset): PlotCandidate {
  const ring = [...preset.ring];
  return {
    ring,
    areaM2: ringAreaM2(ring, context.origin),
    label: preset.name,
    origin: { kind: 'preset', presetId: preset.id },
    evidence: preset.provenance.evidence,
    provenance: preset.provenance,
  };
}

/** Use a boundary the user drew or typed. */
export function plotFromUserRing(
  context: SiteContext,
  ring: readonly LonLat[],
  kind: 'drawn' | 'coordinates' = 'drawn',
): PlotCandidate {
  const copy = [...ring];
  return {
    ring: copy,
    areaM2: ringAreaM2(copy, context.origin),
    label: kind === 'drawn' ? 'Drawn boundary' : 'Entered boundary',
    origin: { kind },
    evidence: 'assumed',
    provenance: {
      sourceId: USER_INPUT_SOURCE_ID,
      method: 'user-drawn',
      evidence: 'assumed',
      note: kind === 'drawn'
        ? 'Study boundary drawn on the plan view. It is a hypothetical boundary, not a cadastral parcel or a title boundary.'
        : 'Study boundary entered as coordinates. It is a hypothetical boundary, not a cadastral parcel or a title boundary.',
    },
  };
}

/** Resolve a map click to a candidate boundary, or null where nothing is mapped. */
export function pickPlotAt(context: SiteContext, point: LonLat): PlotCandidate | null {
  const building = buildingAt(context, point);
  return building ? plotFromBuilding(context, building) : null;
}
