import { describe, expect, it } from 'vitest';
import type { Point2, Polygon2 } from '@sitelens/domain';
import {
  MIN_AREA_M2,
  clipPolygonsByHalfPlane,
  normalizePolygon,
  offsetPolygonInward,
  polygonArea,
  polygonSetKey,
  polygonsArea,
  stripCollinearVertices,
  unionPolygons,
  validatePolygon,
} from './geometry';

function square(size: number, offsetX = 0, offsetY = 0): Point2[] {
  return [
    { x: offsetX, y: offsetY },
    { x: offsetX + size, y: offsetY },
    { x: offsetX + size, y: offsetY + size },
    { x: offsetX, y: offsetY + size },
  ];
}

const strict = { rejectCollinear: true, requirePositiveNetArea: true };

describe('polygon area and validation', () => {
  it('subtracts holes from the outer ring', () => {
    const polygon: Polygon2 = {
      outer: square(20),
      holes: [
        [
          { x: 8, y: 8 },
          { x: 8, y: 12 },
          { x: 12, y: 12 },
          { x: 12, y: 8 },
        ],
      ],
    };
    expect(polygonArea(polygon)).toBeCloseTo(400 - 16, 9);
  });

  it('accepts a simple concave L-shaped plot', () => {
    const polygon: Polygon2 = {
      outer: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 20 },
        { x: 30, y: 20 },
        { x: 30, y: 50 },
        { x: 0, y: 50 },
      ],
      holes: [],
    };
    const validation = validatePolygon(polygon, strict);
    expect(validation.valid).toBe(true);
    expect(validation.areaM2).toBeCloseTo(2100, 9);
  });

  it('rejects a self-intersecting bow-tie', () => {
    const polygon: Polygon2 = {
      outer: [
        { x: 0, y: 0 },
        { x: 20, y: 20 },
        { x: 20, y: 0 },
        { x: 0, y: 20 },
      ],
      holes: [],
    };
    const validation = validatePolygon(polygon, strict);
    expect(validation.valid).toBe(false);
    expect(validation.reasons.join(' ')).toMatch(/self-intersect/i);
  });

  it('rejects a closed ring that repeats its first vertex', () => {
    const ring = square(20);
    ring.push({ x: 0, y: 0 });
    const validation = validatePolygon({ outer: ring, holes: [] }, strict);
    expect(validation.valid).toBe(false);
    expect(validation.reasons.join(' ')).toMatch(/repeats its first vertex/i);
  });

  it('rejects collinear consecutive degeneracy', () => {
    const validation = validatePolygon(
      {
        outer: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 10 },
          { x: 0, y: 10 },
        ],
        holes: [],
      },
      strict,
    );
    expect(validation.valid).toBe(false);
    expect(validation.reasons.join(' ')).toMatch(/collinear/i);
  });

  it('rejects a collapsed zero-area ring', () => {
    const validation = validatePolygon(
      {
        outer: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 20, y: 0 },
        ],
        holes: [],
      },
      strict,
    );
    expect(validation.valid).toBe(false);
    expect(validation.reasons.join(' ')).toMatch(/collapsed|collinear|area/i);
  });

  it('normalizes winding and ring start deterministically', () => {
    const original: Polygon2 = { outer: square(20), holes: [] };
    const reversed: Polygon2 = {
      outer: [...square(20)].reverse(),
      holes: [],
    };
    expect(polygonSetKey([normalizePolygon(original)])).toBe(
      polygonSetKey([normalizePolygon(reversed)]),
    );
  });
});

describe('collinear vertex stripping', () => {
  /*
   * A reader who draws a rectangle with five clicks puts one vertex on an
   * edge. The validator rejected that ring as collinear, so the obvious
   * rectangle was reported as invalid. Finalization strips the redundant
   * point; the enclosed land must not move.
   */
  it('turns a five-click rectangle into a valid four-vertex ring', () => {
    const clicked: Point2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 0, y: 10 },
    ];
    const stripped = stripCollinearVertices(clicked);
    expect(stripped).toHaveLength(4);
    expect(stripped).not.toContainEqual({ x: 10, y: 0 });
    expect(validatePolygon({ outer: stripped, holes: [] }, strict).valid).toBe(true);
    expect(polygonsArea([{ outer: stripped, holes: [] }])).toBeCloseTo(200, 9);
  });

  it('keeps a genuine corner and a concave vertex', () => {
    const open: Point2[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 30 },
      { x: 15, y: 15 },
      { x: 0, y: 30 },
    ];
    expect(stripCollinearVertices(open)).toHaveLength(5);
  });

  it('never reduces a ring below three vertices', () => {
    const line: Point2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ];
    // Three collinear points are a line, not a ring. Stripping stops at the
    // ring minimum and validation still reports the degeneracy.
    expect(stripCollinearVertices(line)).toHaveLength(3);
    expect(validatePolygon({ outer: stripCollinearVertices(line), holes: [] }, strict).valid).toBe(false);
  });
});

describe('integer-millimetre inward offset', () => {
  it('moves the outer ring inward and the hole outward (hole-aware)', () => {
    const polygon: Polygon2 = {
      outer: square(20),
      holes: [
        [
          { x: 8, y: 8 },
          { x: 8, y: 12 },
          { x: 12, y: 12 },
          { x: 12, y: 8 },
        ],
      ],
    };
    const result = offsetPolygonInward([polygon], 1);
    expect(result).toHaveLength(1);
    const offset = result[0]!;
    expect(polygonArea(offset)).toBeCloseTo(18 * 18 - 6 * 6, 6);
    expect(offset.holes).toHaveLength(1);
  });

  it('returns an empty set when the offset collapses a narrow shape', () => {
    const thin: Polygon2 = {
      outer: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    };
    expect(offsetPolygonInward([thin], 2)).toHaveLength(0);
  });

  it('returns two components when a narrow neck collapses', () => {
    const dumbbell: Polygon2 = {
      outer: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 9 },
        { x: 40, y: 9 },
        { x: 40, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 20 },
        { x: 40, y: 20 },
        { x: 40, y: 11 },
        { x: 20, y: 11 },
        { x: 20, y: 20 },
        { x: 0, y: 20 },
      ],
      holes: [],
    };
    expect(validatePolygon(dumbbell, strict).valid).toBe(true);
    const result = offsetPolygonInward([dumbbell], 2);
    expect(result.length).toBe(2);
    expect(polygonsArea(result)).toBeGreaterThan(MIN_AREA_M2);
  });

  it('never increases available area for a larger inward offset', () => {
    const polygon: Polygon2 = {
      outer: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 20 },
        { x: 30, y: 20 },
        { x: 30, y: 50 },
        { x: 0, y: 50 },
      ],
      holes: [],
    };
    const small = offsetPolygonInward([polygon], 1);
    const large = offsetPolygonInward([polygon], 3);
    expect(polygonsArea(large)).toBeLessThan(polygonsArea(small));
    expect(polygonsArea(small)).toBeLessThan(polygonArea(polygon));
  });
});

describe('polygon boolean helpers', () => {
  it('unions overlapping floor plates without double counting', () => {
    const left: Polygon2 = { outer: square(20), holes: [] };
    const right: Polygon2 = { outer: square(20, 10, 0), holes: [] };
    const union = unionPolygons([left, right]);
    expect(polygonsArea(union)).toBeCloseTo(30 * 20, 6);
  });

  it('clips to the allowed side of a half-plane', () => {
    const polygon: Polygon2 = { outer: square(20), holes: [] };
    const clipped = clipPolygonsByHalfPlane([polygon], {
      point: { x: 0, y: 5 },
      normal: { x: 0, y: 1 },
      minDistanceM: 0,
    });
    expect(polygonsArea(clipped)).toBeCloseTo(20 * 15, 6);
  });
});