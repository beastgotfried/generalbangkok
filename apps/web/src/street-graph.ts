import { project } from '@sitelens/engine';
import type { ContextRoad, LonLat, Point2, SiteContext } from '@sitelens/domain';
import { SpatialGrid } from './spatial-index';

/**
 * A walkable graph of the mapped street network, in EPSG:32647 local metres
 * relative to the site origin — the same frame as every other scene object, so
 * a walker and the massing cannot drift apart.
 *
 * Movement is confined to this graph. A free-flying camera in a dense CBD walks
 * through walls, which would make the view a toy; staying on mapped centrelines
 * means every position a user reaches is a real street.
 */
export interface StreetGraph {
  nodes: Point2[];
  /** Neighbour node indices, deduplicated. */
  adjacency: number[][];
  /** Street name per node pair key, for telling the user where they stand. */
  names: Map<string, string>;
  /** Spatial index over undirected edges for fast O(1)-amortized snapping. */
  edgeGrid: SpatialGrid<readonly [number, number]>;
}

/** Position along one directed edge. `t` runs 0 at `from` to 1 at `to`. */
export interface StreetPosition {
  from: number;
  to: number;
  t: number;
}

/** Canonical street-walker camera pose shared across SceneView, MiniMap, and App. */
export interface WalkerPose {
  position: LonLat;
  yaw: number;
  street?: string | null;
}

/**
 * Endpoints within this distance are the same junction. OSM splits a road at
 * every tagging change, and those splits share coordinates, but clipping to the
 * study bbox can leave sub-centimetre gaps.
 */
const JOIN_TOLERANCE_M = 0.05;
const key = (point: Point2) =>
  `${Math.round(point.x / JOIN_TOLERANCE_M)}:${Math.round(point.y / JOIN_TOLERANCE_M)}`;
const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Roads a person could plausibly walk. Excludes nothing by access alone. */
const walkable = (road: ContextRoad) => road.line.length >= 2;

export function buildStreetGraph(context: SiteContext, origin: LonLat): StreetGraph {
  const nodes: Point2[] = [];
  const index = new Map<string, number>();
  const adjacency: number[][] = [];
  const names = new Map<string, string>();
  const edgeGrid = new SpatialGrid<readonly [number, number]>(40);

  const nodeFor = (point: Point2): number => {
    const id = key(point);
    const existing = index.get(id);
    if (existing !== undefined) return existing;
    const created = nodes.length;
    nodes.push(point);
    index.set(id, created);
    adjacency.push([]);
    return created;
  };

  for (const road of context.roads) {
    if (!walkable(road)) continue;
    const line = road.line.map(point => project(point, origin));
    for (let step = 1; step < line.length; step += 1) {
      const a = nodeFor(line[step - 1]!);
      const b = nodeFor(line[step]!);
      if (a === b) continue;
      const edgeId = edgeKey(a, b);
      const added = !names.has(edgeId);
      if (!adjacency[a]!.includes(b)) adjacency[a]!.push(b);
      if (!adjacency[b]!.includes(a)) adjacency[b]!.push(a);
      names.set(edgeId, road.name);
      if (added) {
        const pa = nodes[a]!;
        const pb = nodes[b]!;
        const [from, to] = a < b ? [a, b] : [b, a];
        edgeGrid.insert(
          {
            minX: Math.min(pa.x, pb.x),
            minY: Math.min(pa.y, pb.y),
            maxX: Math.max(pa.x, pb.x),
            maxY: Math.max(pa.y, pb.y),
          },
          [from, to] as const,
        );
      }
    }
  }
  return { nodes, adjacency, names, edgeGrid };
}

const distance = (a: Point2, b: Point2) => Math.hypot(b.x - a.x, b.y - a.y);

/** Shortest distance from a point to a segment, with the parameter that achieves it. */
function projectOnSegment(point: Point2, a: Point2, b: Point2): { t: number; gapM: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) return { t: 0, gapM: distance(point, a) };
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
  return { t, gapM: Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) };
}

/** The closest point on the network to a target, or null on an empty graph. */
export function startPosition(graph: StreetGraph, target: Point2): StreetPosition | null {
  const best = graph.edgeGrid.nearest<StreetPosition>(target, ([from, to]) => {
    const { t, gapM } = projectOnSegment(target, graph.nodes[from]!, graph.nodes[to]!);
    return { distanceM: gapM, result: { from, to, t } };
  });
  return best?.result ?? null;
}

export function positionPoint(graph: StreetGraph, position: StreetPosition): Point2 {
  const a = graph.nodes[position.from]!;
  const b = graph.nodes[position.to]!;
  return { x: a.x + (b.x - a.x) * position.t, y: a.y + (b.y - a.y) * position.t };
}

/** Heading of travel along the current edge, radians, 0 = +x, counter-clockwise. */
export function positionHeading(graph: StreetGraph, position: StreetPosition): number {
  const a = graph.nodes[position.from]!;
  const b = graph.nodes[position.to]!;
  return Math.atan2(b.y - a.y, b.x - a.x);
}

export function streetName(graph: StreetGraph, position: StreetPosition): string {
  return graph.names.get(edgeKey(position.from, position.to)) ?? 'Unnamed street';
}

/** Smallest absolute angle between two headings, in radians. */
function angleDifference(a: number, b: number): number {
  const raw = Math.abs(a - b) % (Math.PI * 2);
  return raw > Math.PI ? Math.PI * 2 - raw : raw;
}

const headingBetween = (graph: StreetGraph, from: number, to: number) =>
  Math.atan2(graph.nodes[to]!.y - graph.nodes[from]!.y, graph.nodes[to]!.x - graph.nodes[from]!.x);

/**
 * The branch at `node` closest to `desiredHeading`, preferring not to double
 * back. At a dead end, only turns around when the walker is actually facing
 * back out of the alley; facing into the dead end stops cleanly instead of
 * silently reversing direction.
 */
function chooseBranch(graph: StreetGraph, node: number, cameFrom: number, desiredHeading: number): number | null {
  const all = graph.adjacency[node]!;
  const onward = all.filter(candidate => candidate !== cameFrom);
  if (onward.length) {
    return onward.reduce((best, candidate) =>
      angleDifference(headingBetween(graph, node, candidate), desiredHeading)
        < angleDifference(headingBetween(graph, node, best), desiredHeading)
        ? candidate
        : best,
    onward[0]!);
  }
  if (!all.includes(cameFrom)) return null;
  return angleDifference(headingBetween(graph, node, cameFrom), desiredHeading) < Math.PI / 2 - 1e-6
    ? cameFrom
    : null;
}

function advanceForward(
  graph: StreetGraph,
  position: StreetPosition,
  distanceM: number,
  desiredHeading: number,
  maxJunctions: number,
): StreetPosition {
  let current = { ...position };
  let remaining = distanceM;
  for (let junction = 0; junction <= maxJunctions; junction += 1) {
    const length = distance(graph.nodes[current.from]!, graph.nodes[current.to]!);
    if (length === 0) return current;
    const travelled = current.t * length + remaining;
    if (travelled <= length) return { ...current, t: Math.max(0, travelled) / length };
    const next = chooseBranch(graph, current.to, current.from, desiredHeading);
    if (next === null) return { ...current, t: 1 };
    remaining = travelled - length;
    current = { from: current.to, to: next, t: 0 };
  }
  return current;
}

/**
 * Walk `distanceM` along the network, orienting along the edge direction that
 * aligns with the walker's travel heading so turning 180° mid-street and
 * pressing forward moves toward what the walker is looking at. Continues
 * through junctions onto the branch closest to `travelHeading`, and stops
 * cleanly at dead ends when facing into them.
 */
export function advance(
  graph: StreetGraph,
  position: StreetPosition,
  distanceM: number,
  desiredHeading: number,
  maxJunctions = 8,
): StreetPosition {
  if (!graph.nodes.length || distanceM === 0) return position;
  const travelHeading = distanceM >= 0 ? desiredHeading : desiredHeading + Math.PI;
  const stepM = Math.abs(distanceM);
  const edgeHeading = positionHeading(graph, position);
  const length = distance(graph.nodes[position.from]!, graph.nodes[position.to]!);
  const remainingToEnd = (1 - position.t) * length;
  let shouldFlip = angleDifference(edgeHeading, travelHeading) > Math.PI / 2 + 1e-6;
  // When approaching a junction within one step and facing an obtuse side
  // street (e.g. 100°), enter the junction rather than reversing mid-block.
  if (shouldFlip && remainingToEnd < stepM) {
    const nextAtEnd = chooseBranch(graph, position.to, position.from, travelHeading);
    if (
      nextAtEnd !== null &&
      nextAtEnd !== position.from &&
      angleDifference(headingBetween(graph, position.to, nextAtEnd), travelHeading) <
        angleDifference(headingBetween(graph, position.to, position.from), travelHeading)
    ) {
      shouldFlip = false;
    }
  }
  const oriented = shouldFlip
    ? { from: position.to, to: position.from, t: 1 - position.t }
    : position;
  return advanceForward(graph, oriented, stepM, travelHeading, maxJunctions);
}

/**
 * Advance along the street graph while avoiding landing inside solid obstacles
 * (existing building footprints or the proposed study massing). Probes ahead
 * past minor corner/arcade intrusions; holds at the last clear position if
 * still obstructed, or allows escape movement when starting inside an obstacle.
 */
export function advanceAvoiding(
  graph: StreetGraph,
  position: StreetPosition,
  distanceM: number,
  desiredHeading: number,
  isBlocked: (point: Point2) => boolean,
): StreetPosition {
  const candidate = advance(graph, position, distanceM, desiredHeading);
  if (!isBlocked(positionPoint(graph, candidate))) return candidate;
  const sign = distanceM >= 0 ? 1 : -1;
  // Probe past minor footpath/corner/arcade intrusions along the same road.
  for (const extraM of [4, 8, 12, 20]) {
    const cleared = advance(graph, candidate, sign * extraM, desiredHeading);
    if (!isBlocked(positionPoint(graph, cleared))) return cleared;
  }
  // If already standing inside an obstacle, step anyway so the walker can escape.
  if (isBlocked(positionPoint(graph, position))) return candidate;
  return position;
}
