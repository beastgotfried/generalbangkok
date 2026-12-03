import { project } from '@sitelens/engine';
import type { ContextRoad, LonLat, Point2, RoadInput, SiteContext } from '@sitelens/domain';

const supportedClasses = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street']);
const allowedAccessTags = new Set(['yes', 'permissive', 'designated']);

/** 1 is the largest supported class. Unknown classes rank last. */
const HIERARCHY: Record<string, number> = {
  primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 5, living_street: 6,
};

/**
 * Roads this close to the nearest candidate count as equally abutting, so a
 * boundary on a corner elects the larger road rather than whichever centreline
 * happens to sit a metre nearer.
 */
const GAP_TOLERANCE_M = 8;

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

export interface FrontageOption {
  roadId: string;
  name: string;
  highway: string;
  /** Endpoints of the centreline segment nearest the boundary, in snapshot order. */
  a: LonLat;
  b: LonLat;
  /** Shortest distance from the boundary to the centreline, in metres. */
  gapM: number;
  /** Cartographic width from the snapshot. Never a legal reserve. */
  displayWidthM: number;
  hierarchy: number;
  /** True when this road is among the nearest and is treated as abutting. */
  abuts: boolean;
}

function pointSegmentDistance(point: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

/**
 * Nearest centreline segment to a closed boundary. Checking boundary vertices
 * against road segments and road vertices against boundary edges covers the
 * minimum distance between two non-crossing segments.
 */
function nearestSegment(ring: readonly Point2[], line: readonly Point2[]): { gapM: number; index: number } | null {
  let best: { gapM: number; index: number } | null = null;
  for (let index = 0; index < line.length - 1; index += 1) {
    const a = line[index]!;
    const b = line[index + 1]!;
    let gap = Infinity;
    for (const vertex of ring) gap = Math.min(gap, pointSegmentDistance(vertex, a, b));
    for (let i = 0; i < ring.length; i += 1) {
      const edgeA = ring[i]!;
      const edgeB = ring[(i + 1) % ring.length]!;
      gap = Math.min(gap, pointSegmentDistance(a, edgeA, edgeB), pointSegmentDistance(b, edgeA, edgeB));
    }
    if (!best || gap < best.gapM) best = { gapM: gap, index };
  }
  return best;
}

/**
 * Every road that could serve as the frontage, best first. The head of the list
 * is the election: among roads that abut the boundary, the largest class wins,
 * because that is the road a screening should measure the height plane against.
 * Ordering is total and deterministic.
 */
export function frontageOptions(context: SiteContext, ring: readonly LonLat[]): FrontageOption[] {
  if (ring.length < 3) return [];
  const local = ring.map(point => project(point, context.origin));
  const found: FrontageOption[] = [];
  for (const road of context.roads) {
    if (!isFrontageCandidate(road) || road.line.length < 2) continue;
    const nearest = nearestSegment(local, road.line.map(point => project(point, context.origin)));
    if (!nearest) continue;
    found.push({
      roadId: road.id,
      name: road.name,
      highway: road.highway ?? 'unclassified',
      a: road.line[nearest.index]!,
      b: road.line[nearest.index + 1]!,
      gapM: Math.round(nearest.gapM * 100) / 100,
      displayWidthM: road.widthM,
      hierarchy: HIERARCHY[road.highway ?? ''] ?? 9,
      abuts: false,
    });
  }
  if (!found.length) return [];
  const minGap = Math.min(...found.map(option => option.gapM));
  const options = found.map(option => ({ ...option, abuts: option.gapM <= minGap + GAP_TOLERANCE_M }));
  return options.sort((left, right) => {
    if (left.abuts !== right.abuts) return left.abuts ? -1 : 1;
    if (left.abuts && left.hierarchy !== right.hierarchy) return left.hierarchy - right.hierarchy;
    if (left.gapM !== right.gapM) return left.gapM - right.gapM;
    return left.roadId < right.roadId ? -1 : left.roadId > right.roadId ? 1 : 0;
  });
}

/** The road a screening should treat as the frontage, or null when none is mapped. */
export function electFrontage(options: readonly FrontageOption[]): FrontageOption | null {
  return options[0] ?? null;
}

/**
 * Road input for a scenario. The reserve width is seeded from the snapshot's
 * display width and stays assumed, because OSM width is cartographic and never
 * establishes a legal reserve. Pass a confirmed reserve to override it.
 */
export function toRoadInput(option: FrontageOption, reserveWidthM?: number): RoadInput {
  return {
    a: option.a,
    b: option.b,
    name: option.name,
    widthM: reserveWidthM ?? option.displayWidthM,
    evidence: 'assumed',
  };
}
