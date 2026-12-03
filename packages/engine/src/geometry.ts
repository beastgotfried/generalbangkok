import type { Bounds2, Point2, Polygon2 } from '@sitelens/domain';
import * as ClipperNamespace from 'clipper-lib';
import * as PolygonClippingNamespace from 'polygon-clipping';
import type {
  MultiPolygon as PolygonClippingMultiPolygon,
  Polygon as PolygonClippingPolygon,
  Ring as PolygonClippingRing,
} from 'polygon-clipping';

const ClipperLib = ((ClipperNamespace as unknown as { default?: typeof ClipperNamespace }).default ??
  (ClipperNamespace as unknown)) as typeof ClipperNamespace;

const polygonClipping = ((PolygonClippingNamespace as unknown as { default?: typeof PolygonClippingNamespace })
  .default ?? (PolygonClippingNamespace as unknown)) as typeof PolygonClippingNamespace;

/** Local metre tolerances. They describe internal geometry checks, not legal tolerances. */
export const COORD_EPS_M = 1e-6;
export const MIN_AREA_M2 = 1e-6;
export const CLIPPER_SCALE = 1000;

export type { Bounds2 };

export interface PolygonValidationOptions {
  rejectCollinear: boolean;
  requirePositiveNetArea: boolean;
}

export interface PolygonValidation {
  valid: boolean;
  reasons: string[];
  areaM2: number;
}

export interface HalfPlane {
  /** A point on the plane boundary. */
  point: Point2;
  /** Unit normal that points to the allowed side of the plane. */
  normal: Point2;
  /** Allowed side starts this far from the boundary point along the normal. */
  minDistanceM: number;
}

const STRICT_VALIDATION: PolygonValidationOptions = {
  rejectCollinear: true,
  requirePositiveNetArea: true,
};

const GENERATED_VALIDATION: PolygonValidationOptions = {
  rejectCollinear: false,
  requirePositiveNetArea: true,
};

export function isFinitePoint(point: Point2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function distanceM(a: Point2, b: Point2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function ringSignedArea(ring: readonly Point2[]): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];
    if (!current || !next) continue;
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

export function ringArea(ring: readonly Point2[]): number {
  return Math.abs(ringSignedArea(ring));
}

/** Net polygon area: outer ring minus all hole rings. */
export function polygonArea(polygon: Polygon2): number {
  let area = ringArea(polygon.outer);
  for (const hole of polygon.holes) {
    area -= ringArea(hole);
  }
  return area;
}

export function polygonsArea(polygons: readonly Polygon2[]): number {
  let area = 0;
  for (const polygon of polygons) {
    area += polygonArea(polygon);
  }
  return area;
}

export function clonePolygon(polygon: Polygon2): Polygon2 {
  return {
    outer: polygon.outer.map((point) => ({ x: point.x, y: point.y })),
    holes: polygon.holes.map((hole) => hole.map((point) => ({ x: point.x, y: point.y }))),
  };
}

export function clonePolygons(polygons: readonly Polygon2[]): Polygon2[] {
  return polygons.map(clonePolygon);
}

export function ringBounds(ring: readonly Point2[]): Bounds2 | null {
  if (ring.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of ring) {
    if (point.x < minX) minX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.x > maxX) maxX = point.x;
    if (point.y > maxY) maxY = point.y;
  }
  return { minX, minY, maxX, maxY };
}

export function boundsOverlap(a: Bounds2, b: Bounds2, margin = 0): boolean {
  return (
    a.minX <= b.maxX + margin &&
    a.maxX + margin >= b.minX &&
    a.minY <= b.maxY + margin &&
    a.maxY + margin >= b.minY
  );
}

export function boundsMinDistance(point: Point2, bounds: Bounds2): number {
  const dx = point.x < bounds.minX ? bounds.minX - point.x : point.x > bounds.maxX ? point.x - bounds.maxX : 0;
  const dy = point.y < bounds.minY ? bounds.minY - point.y : point.y > bounds.maxY ? point.y - bounds.maxY : 0;
  return Math.hypot(dx, dy);
}

export function ringCentroid(ring: readonly Point2[]): Point2 {
  if (ring.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const point of ring) {
    x += point.x;
    y += point.y;
  }
  return { x: x / ring.length, y: y / ring.length };
}

export function pointToSegmentDistance(point: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 1e-12) return distanceM(point, a);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

/** Ray-casting containment test against one closed ring. */
export function pointInRing(point: Point2, ring: readonly Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function polygonBounds(polygons: readonly Polygon2[]): Bounds2 | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const polygon of polygons) {
    for (const ring of [polygon.outer, ...polygon.holes]) {
      for (const point of ring) {
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
      }
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

function comparePoint(a: Point2, b: Point2): number {
  if (a.x !== b.x) return a.x < b.x ? -1 : 1;
  if (a.y !== b.y) return a.y < b.y ? -1 : 1;
  return 0;
}

function rotateRingToLowestVertex(ring: readonly Point2[]): Point2[] {
  if (ring.length === 0) return [];
  let lowestIndex = 0;
  for (let index = 1; index < ring.length; index += 1) {
    const candidate = ring[index];
    const current = ring[lowestIndex];
    if (candidate && current && comparePoint(candidate, current) < 0) {
      lowestIndex = index;
    }
  }
  const result: Point2[] = [];
  for (let offset = 0; offset < ring.length; offset += 1) {
    const point = ring[(lowestIndex + offset) % ring.length];
    if (point) result.push({ x: point.x, y: point.y });
  }
  return result;
}

function normalizeRing(ring: readonly Point2[], clockwise: boolean): Point2[] {
  const copy = ring.map((point) => ({ x: point.x, y: point.y }));
  const signed = ringSignedArea(copy);
  const isClockwise = signed < 0;
  if (signed !== 0 && isClockwise !== clockwise) copy.reverse();
  return rotateRingToLowestVertex(copy);
}

function comparePointArrays(a: readonly Point2[], b: readonly Point2[]): number {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (!left || !right) continue;
    const comparison = comparePoint(left, right);
    if (comparison !== 0) return comparison;
  }
  return a.length - b.length;
}

/**
 * Deterministic representation normalization: outer rings are counter-clockwise, holes are
 * clockwise, each ring starts at its lowest vertex, and holes are ordered geometrically.
 * Winding and ring start are representation choices. They do not repair geometry.
 */
export function normalizePolygon(polygon: Polygon2): Polygon2 {
  const outer = normalizeRing(polygon.outer, false);
  const holes = polygon.holes.map((hole) => normalizeRing(hole, true));
  holes.sort(comparePointArrays);
  return { outer, holes };
}

export function normalizePolygons(polygons: readonly Polygon2[]): Polygon2[] {
  return polygons.map(normalizePolygon);
}

/**
 * Remove vertices that sit on the straight line between their neighbours.
 *
 * A hand-drawn boundary is not a wireframe: a reader who clicks five points
 * to draw a rectangle puts one of them on an edge, and the ring then carries a
 * vertex that adds no land. Validation rejects such a ring as collinear, so the
 * reader who drew the obvious rectangle was told their boundary was invalid.
 * Stripping the redundant vertex is a representation change, not a repair of
 * the shape: each removed point lies on the segment that replaces it, inside
 * the same tolerance the validator uses, so the enclosed area cannot move by
 * more than that tolerance per removed point. A ring needs three vertices to
 * stay a ring, so stripping stops there and a genuinely degenerate ring is
 * still reported by validation rather than silently reduced to a line.
 */
export function stripCollinearVertices(
  ring: readonly Point2[],
  toleranceM: number = COORD_EPS_M,
): Point2[] {
  let current: Point2[] = ring.map((point) => ({ x: point.x, y: point.y }));
  if (current.length <= 3) return current;
  const tolerance = Number.isFinite(toleranceM) && toleranceM > 0 ? toleranceM : COORD_EPS_M;
  for (let pass = 0; pass < ring.length; pass += 1) {
    if (current.length <= 3) break;
    const next: Point2[] = [];
    for (let index = 0; index < current.length; index += 1) {
      const previous = current[(index + current.length - 1) % current.length]!;
      const point = current[index]!;
      const following = current[(index + 1) % current.length]!;
      const base = distanceM(previous, following);
      if (base <= COORD_EPS_M) {
        // Two neighbours coincide: this point is a spike with no area.
        continue;
      }
      const twiceArea = Math.abs(
        (point.x - previous.x) * (following.y - previous.y) -
        (point.y - previous.y) * (following.x - previous.x),
      );
      const perpendicular = twiceArea / base;
      // Only a point strictly between its neighbours is redundant. A point
      // that doubles back lies on the line but carries the ring's direction,
      // and removing it would change the shape.
      const between =
        (point.x - previous.x) * (following.x - point.x) +
        (point.y - previous.y) * (following.y - point.y) >=
        0;
      // Keep at least three vertices in the ring while scanning.
      if (perpendicular <= tolerance && between && next.length + (current.length - index - 1) >= 3) {
        continue;
      }
      next.push(point);
    }
    if (next.length === current.length) break;
    current = next;
  }
  return current.length >= 3 ? current : ring.map((point) => ({ x: point.x, y: point.y }));
}

function pointOnSegment(point: Point2, a: Point2, b: Point2): boolean {
  const crossValue = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
  const scale = Math.max(1, distanceM(a, b));
  if (Math.abs(crossValue) > COORD_EPS_M * scale) return false;
  return (
    point.x >= Math.min(a.x, b.x) - COORD_EPS_M &&
    point.x <= Math.max(a.x, b.x) + COORD_EPS_M &&
    point.y >= Math.min(a.y, b.y) - COORD_EPS_M &&
    point.y <= Math.max(a.y, b.y) + COORD_EPS_M
  );
}

function orientationValue(a: Point2, b: Point2, c: Point2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect(a: Point2, b: Point2, c: Point2, d: Point2): boolean {
  const tolerance = COORD_EPS_M * Math.max(1, distanceM(a, b), distanceM(c, d));
  const o1 = orientationValue(a, b, c);
  const o2 = orientationValue(a, b, d);
  const o3 = orientationValue(c, d, a);
  const o4 = orientationValue(c, d, b);
  if (o1 > tolerance && o2 < -tolerance && o3 < -tolerance && o4 > tolerance) return true;
  if (o1 < -tolerance && o2 > tolerance && o3 > tolerance && o4 < -tolerance) return true;
  if (Math.abs(o1) <= tolerance && pointOnSegment(c, a, b)) return true;
  if (Math.abs(o2) <= tolerance && pointOnSegment(d, a, b)) return true;
  if (Math.abs(o3) <= tolerance && pointOnSegment(a, c, d)) return true;
  if (Math.abs(o4) <= tolerance && pointOnSegment(b, c, d)) return true;
  return false;
}

function pointInRingStatus(point: Point2, ring: readonly Point2[]): 'inside' | 'outside' | 'boundary' {
  let inside = false;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if (!a || !b) continue;
    if (pointOnSegment(point, a, b)) return 'boundary';
    const crosses = (a.y > point.y) !== (b.y > point.y);
    if (crosses) {
      const xAtY = a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (xAtY > point.x) inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}

function validateRing(
  ring: readonly Point2[],
  label: string,
  options: PolygonValidationOptions,
  reasons: string[],
): number {
  const before = reasons.length;
  if (!Array.isArray(ring) || ring.length < 3) {
    reasons.push(`${label} has fewer than 3 vertices.`);
    return 0;
  }
  if (ring.some((point) => !point || !isFinitePoint(point))) {
    reasons.push(`${label} has a non-finite coordinate.`);
  }
  const count = ring.length;
  for (let index = 0; index < count; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % count];
    if (!current || !next) continue;
    if (distanceM(current, next) <= COORD_EPS_M) {
      if (index === count - 1) {
        reasons.push(`${label} repeats its first vertex at the end; domain rings are open.`);
      } else {
        reasons.push(`${label} has repeated consecutive vertices at indices ${index} and ${index + 1}.`);
      }
    }
  }
  for (let first = 0; first < count; first += 1) {
    const a = ring[first];
    if (!a) continue;
    for (let second = first + 1; second < count; second += 1) {
      const b = ring[second];
      if (!b) continue;
      const adjacent = second === first + 1 || (first === 0 && second === count - 1);
      if (adjacent) continue;
      if (distanceM(a, b) <= COORD_EPS_M) {
        reasons.push(`${label} repeats a vertex at indices ${first} and ${second}.`);
      }
    }
  }
  if (options.rejectCollinear) {
    for (let index = 0; index < count; index += 1) {
      const a = ring[index];
      const b = ring[(index + 1) % count];
      const c = ring[(index + 2) % count];
      if (!a || !b || !c) continue;
      const length = distanceM(a, b);
      if (length <= COORD_EPS_M) continue;
      const perpendicular = Math.abs(orientationValue(a, b, c)) / length;
      if (perpendicular <= COORD_EPS_M) {
        reasons.push(`${label} has collinear consecutive vertices near indices ${index}, ${(index + 1) % count}, ${(index + 2) % count}.`);
      }
    }
  }
  for (let first = 0; first < count; first += 1) {
    const a = ring[first];
    const b = ring[(first + 1) % count];
    if (!a || !b) continue;
    for (let second = first + 1; second < count; second += 1) {
      const c = ring[second];
      const d = ring[(second + 1) % count];
      if (!c || !d) continue;
      const adjacent = second === first + 1 || (first === 0 && second === count - 1);
      if (adjacent) continue;
      if (segmentsIntersect(a, b, c, d)) {
        reasons.push(`${label} is self-intersecting between edges ${first} and ${second}.`);
      }
    }
  }
  const area = Math.abs(ringSignedArea(ring));
  if (area <= MIN_AREA_M2) {
    reasons.push(`${label} has collapsed to zero or near-zero area.`);
  }
  if (options.requirePositiveNetArea && area === 0 && reasons.length === before) {
    reasons.push(`${label} has zero area.`);
  }
  return ringSignedArea(ring);
}

function ringStrictlyInside(inner: readonly Point2[], outer: readonly Point2[]): boolean {
  if (inner.length < 3 || outer.length < 3) return false;
  for (const point of inner) {
    if (pointInRingStatus(point, outer) !== 'inside') return false;
  }
  for (let first = 0; first < inner.length; first += 1) {
    const a = inner[first];
    const b = inner[(first + 1) % inner.length];
    if (!a || !b) continue;
    for (let second = 0; second < outer.length; second += 1) {
      const c = outer[second];
      const d = outer[(second + 1) % outer.length];
      if (!c || !d) continue;
      if (segmentsIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

function ringsAreDisjoint(first: readonly Point2[], second: readonly Point2[]): boolean {
  for (let left = 0; left < first.length; left += 1) {
    const a = first[left];
    const b = first[(left + 1) % first.length];
    if (!a || !b) continue;
    for (let right = 0; right < second.length; right += 1) {
      const c = second[right];
      const d = second[(right + 1) % second.length];
      if (!c || !d) continue;
      if (segmentsIntersect(a, b, c, d)) return false;
    }
  }
  for (const point of first) {
    if (pointInRingStatus(point, second) !== 'outside') return false;
  }
  for (const point of second) {
    if (pointInRingStatus(point, first) !== 'outside') return false;
  }
  return true;
}

export function validatePolygon(
  polygon: Polygon2,
  options: PolygonValidationOptions = STRICT_VALIDATION,
): PolygonValidation {
  const reasons: string[] = [];
  if (!polygon || !Array.isArray(polygon.outer) || !Array.isArray(polygon.holes)) {
    return { valid: false, reasons: ['Polygon is missing an outer ring or hole list.'], areaM2: 0 };
  }
  validateRing(polygon.outer, 'Outer ring', options, reasons);
  for (let index = 0; index < polygon.holes.length; index += 1) {
    const hole = polygon.holes[index];
    if (!hole) continue;
    validateRing(hole, `Hole ${index}`, options, reasons);
    if (!ringStrictlyInside(hole, polygon.outer)) {
      reasons.push(`Hole ${index} is not strictly inside the outer ring.`);
    }
  }
  for (let first = 0; first < polygon.holes.length; first += 1) {
    const a = polygon.holes[first];
    if (!a) continue;
    for (let second = first + 1; second < polygon.holes.length; second += 1) {
      const b = polygon.holes[second];
      if (!b) continue;
      if (!ringsAreDisjoint(a, b)) {
        reasons.push(`Holes ${first} and ${second} overlap, touch, or are nested.`);
      }
    }
  }
  const areaM2 = polygonArea(polygon);
  if (options.requirePositiveNetArea && areaM2 <= MIN_AREA_M2) {
    reasons.push('Net polygon area is zero or near-zero after holes are subtracted.');
  }
  return { valid: reasons.length === 0, reasons, areaM2 };
}

function pathFromRing(ring: readonly Point2[]): ClipperNamespace.Path {
  const path: ClipperNamespace.Path = [];
  for (const point of ring) {
    const X = Math.round(point.x * CLIPPER_SCALE);
    const Y = Math.round(point.y * CLIPPER_SCALE);
    const previous = path[path.length - 1];
    if (!previous || previous.X !== X || previous.Y !== Y) {
      path.push({ X, Y });
    }
  }
  if (path.length > 1) {
    const first = path[0];
    const last = path[path.length - 1];
    if (first && last && first.X === last.X && first.Y === last.Y) path.pop();
  }
  return path;
}

function clipperPathToRing(path: readonly ClipperNamespace.IntPoint[]): Point2[] {
  const ring: Point2[] = [];
  for (const point of path) {
    ring.push({ x: point.X / CLIPPER_SCALE, y: point.Y / CLIPPER_SCALE });
  }
  if (ring.length > 1) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first && last && distanceM(first, last) <= COORD_EPS_M / 10) ring.pop();
  }
  return ring;
}

function clipperExPolygonsToPolygons(exPolygons: readonly ClipperNamespace.ExPolygon[]): Polygon2[] {
  const polygons: Polygon2[] = [];
  for (const exPolygon of exPolygons) {
    const outer = normalizeRing(clipperPathToRing(exPolygon.outer), false);
    if (outer.length < 3 || ringArea(outer) <= MIN_AREA_M2) continue;
    const holes: Point2[][] = [];
    for (const path of exPolygon.holes) {
      const hole = normalizeRing(clipperPathToRing(path), true);
      if (hole.length >= 3 && ringArea(hole) > MIN_AREA_M2) holes.push(hole);
    }
    const polygon = normalizePolygon({ outer, holes });
    if (validatePolygon(polygon, GENERATED_VALIDATION).valid) polygons.push(polygon);
  }
  return polygons;
}

/**
 * Inward offset with integer-millimetre Clipper coordinates. Outer rings move inward and
 * holes move outward because their normalized orientations are opposite. The operation
 * supports multiple outer rings and returns an empty array when every part collapses.
 */
export function offsetPolygonInward(polygons: readonly Polygon2[], distanceM: number): Polygon2[] {
  if (polygons.length === 0) return [];
  const delta = Math.round(distanceM * CLIPPER_SCALE);
  if (delta <= 0) return normalizePolygons(clonePolygons(polygons));
  const paths: ClipperNamespace.Paths = [];
  for (const polygon of polygons) {
    const outer = pathFromRing(normalizeRing(polygon.outer, false));
    if (outer.length >= 3) paths.push(outer);
    for (const hole of polygon.holes) {
      const path = pathFromRing(normalizeRing(hole, true));
      if (path.length >= 3) paths.push(path);
    }
  }
  if (paths.length === 0) return [];
  const offset = new ClipperLib.ClipperOffset(2, 0.25);
  offset.AddPaths(paths, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  offset.Execute(tree, -delta);
  const exPolygons = ClipperLib.JS.PolyTreeToExPolygons(tree);
  return clipperExPolygonsToPolygons(exPolygons);
}

/**
 * polygon-clipping loses its sweep-line invariants on vertices that are
 * near-coincident without being exactly equal, and throws rather than returning
 * a wrong answer. Snapping every boolean input to whole millimetres turns those
 * near-coincidences into exact equality, which the library does handle. One
 * millimetre is far below the precision any screening result is reported at.
 */
const CLIPPING_SNAP_M = 1e-3;
const snapForClipping = (value: number): number =>
  Math.round(value / CLIPPING_SNAP_M) * CLIPPING_SNAP_M;

function ringToPolygonClipping(ring: readonly Point2[]): PolygonClippingRing {
  const result: PolygonClippingRing = [];
  for (const point of ring) {
    const x = snapForClipping(point.x);
    const y = snapForClipping(point.y);
    // Snapping can land two vertices on each other. A repeated vertex is itself
    // a degeneracy, so drop it here instead of handing it to the library.
    const last = result[result.length - 1];
    if (last && last[0] === x && last[1] === y) continue;
    result.push([x, y]);
  }
  if (result.length > 1) {
    const first = result[0];
    const last = result[result.length - 1];
    if (first && last && first[0] === last[0] && first[1] === last[1]) result.pop();
  }
  if (result.length > 0) {
    const first = result[0];
    if (first) result.push([first[0], first[1]]);
  }
  return result;
}

function toPolygonClippingPolygon(polygon: Polygon2): PolygonClippingPolygon {
  return [ringToPolygonClipping(polygon.outer), ...polygon.holes.map(ringToPolygonClipping)];
}

function toPolygonClippingMulti(polygons: readonly Polygon2[]): PolygonClippingMultiPolygon {
  return polygons.map(toPolygonClippingPolygon);
}

function polygonClippingRingToRing(ring: PolygonClippingRing): Point2[] {
  const points: Point2[] = [];
  for (const pair of ring) {
    points.push({ x: pair[0], y: pair[1] });
  }
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first && last && distanceM(first, last) <= COORD_EPS_M / 10) points.pop();
  }
  return points;
}

function fromPolygonClipping(multi: PolygonClippingMultiPolygon): Polygon2[] {
  const polygons: Polygon2[] = [];
  for (const polygon of multi) {
    const outerRing = polygon[0];
    if (!outerRing) continue;
    const outer = normalizeRing(polygonClippingRingToRing(outerRing), false);
    if (outer.length < 3 || ringArea(outer) <= MIN_AREA_M2) continue;
    const holes: Point2[][] = [];
    for (let index = 1; index < polygon.length; index += 1) {
      const holeRing = polygon[index];
      if (!holeRing) continue;
      const hole = normalizeRing(polygonClippingRingToRing(holeRing), true);
      if (hole.length >= 3 && ringArea(hole) > MIN_AREA_M2) holes.push(hole);
    }
    const result = normalizePolygon({ outer, holes });
    if (validatePolygon(result, GENERATED_VALIDATION).valid) polygons.push(result);
  }
  return polygons;
}

/**
 * Union through polygon-clipping. The library loses its sweep-line invariants
 * on nested, near-coincident input and throws rather than returning a wrong
 * answer: the shipped Silom study reached that at 18 storeys when floor plates
 * were unioned to find a footprint. Do not union a nested plate stack; the
 * largest member already is the union. Inputs that may be near-coincident need
 * coordinate snapping first.
 */
export function unionPolygons(polygons: readonly Polygon2[]): Polygon2[] {
  if (polygons.length === 0) return [];
  if (polygons.length === 1) {
    const only = polygons[0];
    return only ? normalizePolygons([clonePolygon(only)]) : [];
  }
  const multi = toPolygonClippingMulti(polygons);
  if (multi.length === 0) return [];
  const first = multi[0];
  if (!first) return [];
  const result = polygonClipping.union(first, ...multi.slice(1));
  return fromPolygonClipping(result);
}

export function intersectPolygons(
  subject: readonly Polygon2[],
  clip: readonly Polygon2[],
): Polygon2[] {
  if (subject.length === 0 || clip.length === 0) return [];
  const subjectMulti = toPolygonClippingMulti(subject);
  const clipMulti = toPolygonClippingMulti(clip);
  const subjectFirst = subjectMulti[0];
  const clipFirst = clipMulti[0];
  if (!subjectFirst || !clipFirst) return [];
  const result = polygonClipping.intersection(subjectMulti, ...clipMulti);
  return fromPolygonClipping(result);
}

export function differencePolygons(
  subject: readonly Polygon2[],
  clip: readonly Polygon2[],
): Polygon2[] {
  if (subject.length === 0) return [];
  if (clip.length === 0) return normalizePolygons(clonePolygons(subject));
  const subjectMulti = toPolygonClippingMulti(subject);
  const clipMulti = toPolygonClippingMulti(clip);
  const subjectFirst = subjectMulti[0];
  const clipFirst = clipMulti[0];
  if (!subjectFirst || !clipFirst) return [];
  const result = polygonClipping.difference(subjectMulti, ...clipMulti);
  return fromPolygonClipping(result);
}

/** Clip polygon sets to the allowed side of a half-plane. */
export function clipPolygonsByHalfPlane(
  polygons: readonly Polygon2[],
  plane: HalfPlane,
): Polygon2[] {
  if (polygons.length === 0) return [];
  const normalLength = Math.hypot(plane.normal.x, plane.normal.y);
  if (!(normalLength > 0)) return [];
  const nx = plane.normal.x / normalLength;
  const ny = plane.normal.y / normalLength;
  const tx = -ny;
  const ty = nx;
  const bounds = polygonBounds(polygons);
  if (!bounds) return [];
  let maxTangent = 1;
  let maxDepth = Number.NEGATIVE_INFINITY;
  for (const polygon of polygons) {
    for (const ring of [polygon.outer, ...polygon.holes]) {
      for (const point of ring) {
        const dx = point.x - plane.point.x;
        const dy = point.y - plane.point.y;
        maxTangent = Math.max(maxTangent, Math.abs(dx * tx + dy * ty));
        maxDepth = Math.max(maxDepth, dx * nx + dy * ny);
      }
    }
  }
  if (maxDepth <= plane.minDistanceM - COORD_EPS_M) return [];
  const extent = Math.max(
    100,
    4 * (maxTangent + Math.abs(plane.minDistanceM) + Math.max(0, maxDepth - plane.minDistanceM) + 10),
  );
  const baseX = plane.point.x + nx * plane.minDistanceM;
  const baseY = plane.point.y + ny * plane.minDistanceM;
  const rectangle: Polygon2 = {
    outer: [
      { x: baseX - tx * extent, y: baseY - ty * extent },
      { x: baseX + tx * extent, y: baseY + ty * extent },
      { x: baseX + tx * extent + nx * extent * 2, y: baseY + ty * extent + ny * extent * 2 },
      { x: baseX - tx * extent + nx * extent * 2, y: baseY - ty * extent + ny * extent * 2 },
    ],
    holes: [],
  };
  return intersectPolygons(polygons, [rectangle]);
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function polygonKey(polygon: Polygon2): string {
  const normalized = normalizePolygon(polygon);
  return JSON.stringify([
    normalized.outer.map((point) => [roundTo(point.x, 6), roundTo(point.y, 6)]),
    ...normalized.holes.map((hole) =>
      hole.map((point) => [roundTo(point.x, 6), roundTo(point.y, 6)]),
    ),
  ]);
}

export function polygonSetKey(polygons: readonly Polygon2[]): string {
  return JSON.stringify(polygons.map(polygonKey).sort());
}
