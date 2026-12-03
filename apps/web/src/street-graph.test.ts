import { describe, expect, it } from 'vitest';
import { siteContext } from '@sitelens/data';
import type { Point2 } from '@sitelens/domain';
import { at, testContext, testRoad } from './test-fixtures';
import {
  advance, advanceAvoiding, buildStreetGraph, positionHeading, positionPoint, startPosition, streetName,
} from './street-graph';

/** A cross: east-west through the origin, north-south crossing it at x=0. */
const crossContext = () => testContext([], [
  testRoad('way/ew', 'primary', [at(-5, 0), at(0, 0), at(5, 0)]),
  testRoad('way/ns', 'residential', [at(0, -5), at(0, 0), at(0, 5)]),
]);

const near = (point: Point2, x: number, y: number, tolerance = 0.5) => {
  expect(point.x).toBeCloseTo(x, Math.abs(x) < 1 ? 1 : 0);
  expect(Math.abs(point.y - y)).toBeLessThan(tolerance);
};

describe('buildStreetGraph', () => {
  it('joins roads that share a junction into one node', () => {
    const graph = buildStreetGraph(crossContext(), at(0, 0));
    // Five nodes, not six: the crossing point is shared, not duplicated.
    expect(graph.nodes).toHaveLength(5);
    const centre = graph.nodes.findIndex(node => Math.hypot(node.x, node.y) < 0.5);
    expect(graph.adjacency[centre]).toHaveLength(4);
  });

  it('keeps the street name for each edge', () => {
    const graph = buildStreetGraph(crossContext(), at(0, 0));
    const position = startPosition(graph, { x: 25, y: 0 })!;
    expect(streetName(graph, position)).toBe('primary way/ew');
  });

  it('builds a connected graph from the shipped Silom context', () => {
    const graph = buildStreetGraph(siteContext, siteContext.origin);
    expect(graph.nodes.length).toBeGreaterThan(500);
    expect(graph.adjacency.every(list => list.length > 0)).toBe(true);
  });
});

describe('walking the network', () => {
  const graph = buildStreetGraph(crossContext(), at(0, 0));
  const east = 0;

  it('snaps an arbitrary target onto the nearest street', () => {
    // 20 m north of the east-west road: the walker must land on the road.
    const position = startPosition(graph, { x: 20, y: 20 })!;
    near(positionPoint(graph, position), 20, 0);
  });

  it('walks forward along a street', () => {
    const start = startPosition(graph, { x: -30, y: 0 })!;
    const moved = advance(graph, start, 10, positionHeading(graph, start));
    const before = positionPoint(graph, start);
    const after = positionPoint(graph, moved);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeCloseTo(10, 1);
  });

  it('returns to where it started after walking out and back', () => {
    const start = startPosition(graph, { x: -30, y: 0 })!;
    const heading = positionHeading(graph, start);
    const there = advance(graph, start, 18, heading);
    const back = advance(graph, there, -18, heading);
    const origin = positionPoint(graph, start);
    const returned = positionPoint(graph, back);
    expect(Math.hypot(returned.x - origin.x, returned.y - origin.y)).toBeLessThan(0.5);
  });

  it('carries straight through a junction when looking straight ahead', () => {
    const start = startPosition(graph, { x: -20, y: 0 })!;
    const moved = advance(graph, start, 40, east);
    const point = positionPoint(graph, moved);
    expect(point.x).toBeGreaterThan(5);
    expect(Math.abs(point.y)).toBeLessThan(1);
  });

  it('turns at a junction onto the branch the walker is facing', () => {
    const start = startPosition(graph, { x: -20, y: 0 })!;
    // Facing north on arrival at the crossing takes the north branch.
    const moved = advance(graph, start, 40, Math.PI / 2);
    const point = positionPoint(graph, moved);
    expect(point.y).toBeGreaterThan(5);
    expect(Math.abs(point.x)).toBeLessThan(1);
  });

  it('stops cleanly at a dead end without reversing backwards while looking into it', () => {
    const line = testContext([], [testRoad('way/stub', 'residential', [at(0, 0), at(3, 0)])]);
    const stub = buildStreetGraph(line, at(0, 0));
    const start = startPosition(stub, { x: 0, y: 0 })!;
    const moved = advance(stub, start, 1000, 0);
    const point = positionPoint(stub, moved);
    expect(Math.hypot(point.x, point.y)).toBeLessThanOrEqual(31);
    expect(point.x).toBeGreaterThan(25);
    // Turning around and walking forward leaves the dead end smoothly.
    const turnedBack = advance(stub, moved, 10, Math.PI);
    expect(positionPoint(stub, turnedBack).x).toBeLessThan(point.x - 5);
  });

  it('walks toward the heading when the walker turns around mid-street', () => {
    const start = startPosition(graph, { x: 0, y: 0 })!;
    const west = advance(graph, start, 15, Math.PI);
    expect(positionPoint(graph, west).x).toBeLessThan(-10);
    const eastAgain = advance(graph, west, 15, 0);
    expect(positionPoint(graph, eastAgain).x).toBeGreaterThan(-3);
  });

  it('avoids landing inside a blocked obstacle while walking', () => {
    const start = startPosition(graph, { x: -30, y: 0 })!;
    const blocked = (p: Point2) => p.x > -24 && p.x < -16;
    const stepped = advanceAvoiding(graph, start, 10, 0, blocked);
    expect(blocked(positionPoint(graph, stepped))).toBe(false);
  });

  it('never leaves the street network however far it walks', () => {
    const silom = buildStreetGraph(siteContext, siteContext.origin);
    let position = startPosition(silom, { x: 0, y: 0 })!;
    for (let step = 0; step < 300; step += 1) {
      position = advance(silom, position, 12, (step % 8) * (Math.PI / 4));
      const point = positionPoint(silom, position);
      expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
      expect(position.t).toBeGreaterThanOrEqual(0);
      expect(position.t).toBeLessThanOrEqual(1);
      // Every reachable position lies on a mapped edge, by construction.
      expect(silom.adjacency[position.from]).toContain(position.to);
    }
  });

  it('returns the position unchanged on an empty network', () => {
    const empty = buildStreetGraph(testContext([], []), at(0, 0));
    const position = { from: 0, to: 0, t: 0 };
    expect(advance(empty, position, 10, 0)).toEqual(position);
  });
});
