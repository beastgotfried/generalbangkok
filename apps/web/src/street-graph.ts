import { project } from '@sitelens/engine';
import type { ContextRoad, LonLat, Point2, SiteContext } from '@sitelens/domain';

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
}

/** Position along one directed edge. `t` runs 0 at `from` to 1 at `to`. */
export interface StreetPosition {
  from: number;
  to: number;
  t: number;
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
      if (!adjacency[a]!.includes(b)) adjacency[a]!.push(b);
      if (!adjacency[b]!.includes(a)) adjacency[b]!.push(a);
      names.set(edgeKey(a, b), road.name);
    }
  }
  return { nodes, adjacency, names };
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
  let best: { position: StreetPosition; gapM: number } | null = null;
  for (let from = 0; from < graph.nodes.length; from += 1) {
    for (const to of graph.adjacency[from]!) {
      if (to < from) continue;
      const { t, gapM } = projectOnSegment(target, graph.nodes[from]!, graph.nodes[to]!);
      if (!best || gapM < best.gapM) best = { position: { from, to, t }, gapM };
    }
  }
  return best?.position ?? null;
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

/** The branch at `node` closest to `desiredHeading`, preferring not to double back. */
function chooseBranch(graph: StreetGraph, node: number, cameFrom: number, desiredHeading: number): number | null {
  const all = graph.adjacency[node]!;
  const onward = all.filter(candidate => candidate !== cameFrom);
  const pool = onward.length ? onward : all;
  if (!pool.length) return null;
  return pool.reduce((best, candidate) =>
    angleDifference(headingBetween(graph, node, candidate), desiredHeading)
      < angleDifference(headingBetween(graph, node, best), desiredHeading)
      ? candidate
      : best,
  pool[0]!);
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
 * Walk `distanceM` along the network, continuing through junctions onto the
 * branch closest to `desiredHeading`. Looking where you want to go and then
 * moving is how a street walker behaves, and it keeps turning on one control.
 *
 * Negative distance walks backwards, handled by flipping the edge and walking
 * forward, so only one traversal path has to be correct. `maxJunctions` caps
 * the walk so a degenerate graph cannot loop without end.
 */
export function advance(
  graph: StreetGraph,
  position: StreetPosition,
  distanceM: number,
  desiredHeading: number,
  maxJunctions = 8,
): StreetPosition {
  if (!graph.nodes.length) return position;
  if (distanceM < 0) {
    const flipped = { from: position.to, to: position.from, t: 1 - position.t };
    const walked = advanceForward(graph, flipped, -distanceM, desiredHeading + Math.PI, maxJunctions);
    return { from: walked.to, to: walked.from, t: 1 - walked.t };
  }
  return advanceForward(graph, position, distanceM, desiredHeading, maxJunctions);
}
