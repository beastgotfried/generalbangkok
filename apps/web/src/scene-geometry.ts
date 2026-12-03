import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FloorPlate, Point2, Polygon2 } from '@sitelens/domain';

/** Display conversion only: engine (east, north, elevation) → Three (x, y, -z). */
export function makeShape(polygon: Polygon2): THREE.Shape {
  const shape = new THREE.Shape(polygon.outer.map(p => new THREE.Vector2(p.x, p.y)));
  for (const hole of polygon.holes) shape.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(p.x, p.y))));
  return shape;
}

export function mergeAndDispose(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (!parts.length) return new THREE.BufferGeometry();
  try {
    const merged = mergeGeometries(parts);
    if (!merged) throw new Error('The scene geometry could not be combined. The assessment remains available in Plan.');
    return merged;
  } finally {
    for (const part of parts) part.dispose();
  }
}

/** Retain every floor outline and hole. The renderer never derives a new floor area. */
export function buildPlateGeometry(plate: FloorPlate): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(plate.polygons.map(makeShape), {
    depth: plate.heightM, bevelEnabled: false, steps: 1, curveSegments: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, plate.elevationM, 0);
  return geometry;
}

export function buildMassingGeometry(plates: readonly FloorPlate[]) {
  const parts: THREE.BufferGeometry[] = [];
  const outlines: THREE.BufferGeometry[] = [];
  for (const plate of plates) {
    const part = buildPlateGeometry(plate);
    parts.push(part);
    outlines.push(new THREE.EdgesGeometry(part));
  }
  return { solid: mergeAndDispose(parts), edges: mergeAndDispose(outlines) };
}

function orientation(a: Point2, b: Point2, c: Point2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsCross(a: Point2, b: Point2, c: Point2, d: Point2): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

export function pointInRing(point: Point2, ring: readonly Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > point.y !== b.y > point.y
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Whether two closed rings share any area. Used to tell existing buildings that
 * fall inside a study boundary from untouched context, so an overlap reads as
 * information rather than as the proposal clipping through something.
 */
export function polygonsOverlap(left: readonly Point2[], right: readonly Point2[]): boolean {
  if (left.length < 3 || right.length < 3) return false;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]!;
    const b = left[(i + 1) % left.length]!;
    for (let j = 0; j < right.length; j += 1) {
      if (segmentsCross(a, b, right[j]!, right[(j + 1) % right.length]!)) return true;
    }
  }
  return pointInRing(left[0]!, right) || pointInRing(right[0]!, left);
}

/** Identifies a plate's outline so levels that repeat it can be collapsed. */
function outlineKey(plate: FloorPlate): string {
  return plate.polygons
    .map(polygon => [polygon.outer, ...polygon.holes]
      .map(ring => ring.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(';'))
      .join('|'))
    .join('#');
}

function pushLoop(positions: number[], ring: readonly Point2[], y: number) {
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index]!;
    const b = ring[(index + 1) % ring.length]!;
    positions.push(a.x, y, -a.y, b.x, y, -b.y);
  }
}

function pushVerticals(positions: number[], ring: readonly Point2[], bottomY: number, topY: number) {
  for (const point of ring) positions.push(point.x, bottomY, -point.y, point.x, topY, -point.y);
}

/** Contour bands drawn through a tall envelope before it reads as noise. */
const MAX_ENVELOPE_CONTOURS = 8;

/**
 * Outline of the maximum buildable volume, as a tapered cage.
 *
 * The road height plane steps the envelope back at every single level, so one
 * outline per floor is truthful but at 30 storeys it renders as a venetian
 * blind that reads as a rendering fault. Levels that repeat an outline collapse
 * into one band, and a tall stack is then sampled down to a bounded number of
 * contours, always keeping the base and the top. Verticals run between
 * consecutive contours so the taper stays continuous. The silhouette and the
 * top are exact; intermediate contours are a drawing choice, never a change to
 * the assessed envelope.
 */
export function buildEnvelopeOutline(plates: readonly FloorPlate[]): THREE.BufferGeometry {
  const runs: { plate: FloorPlate; topM: number }[] = [];
  let index = 0;
  while (index < plates.length) {
    const start = plates[index]!;
    const key = outlineKey(start);
    let end = index;
    while (end + 1 < plates.length && outlineKey(plates[end + 1]!) === key) end += 1;
    const last = plates[end]!;
    runs.push({ plate: start, topM: last.elevationM + last.heightM });
    index = end + 1;
  }

  const sampled = runs.length <= MAX_ENVELOPE_CONTOURS
    ? runs
    : Array.from({ length: MAX_ENVELOPE_CONTOURS }, (_, step) =>
        runs[Math.round((step * (runs.length - 1)) / (MAX_ENVELOPE_CONTOURS - 1))]!);

  const positions: number[] = [];
  for (let order = 0; order < sampled.length; order += 1) {
    const current = sampled[order]!;
    const spanTopM = sampled[order + 1]?.plate.elevationM ?? current.topM;
    for (const polygon of current.plate.polygons) {
      for (const ring of [polygon.outer, ...polygon.holes]) {
        if (ring.length < 3) continue;
        pushLoop(positions, ring, current.plate.elevationM);
        pushVerticals(positions, ring, current.plate.elevationM, spanTopM);
      }
    }
  }
  const top = plates[plates.length - 1];
  if (top) {
    for (const polygon of top.polygons) {
      for (const ring of [polygon.outer, ...polygon.holes]) {
        if (ring.length >= 3) pushLoop(positions, ring, top.elevationM + top.heightM);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

/** At or above this share inside the boundary, a building is being replaced. */
export const REPLACED_FRACTION = 0.6;

export type ContextTreatment = 'plain' | 'replaced' | 'conflicting';

/**
 * Decide the one treatment a mapped building gets against the study boundary.
 *
 * Exactly one, which is the point. Drawing the untouched set as "all
 * footprints" and then drawing the overlapping ones again on top put coplanar
 * copies on screen that z-fought into dotted seams, and buried the ground
 * outline under the solid copy it was meant to replace.
 */
export function classifyFootprint(
  footprint: { outer: readonly Point2[]; holes: readonly Point2[][] },
  plot: readonly Point2[],
  overlaps: (left: readonly Point2[], right: readonly Point2[]) => boolean,
  areaOf: (rings: { outer: readonly Point2[]; holes: readonly Point2[][] }[]) => number,
  sharedWith: (outer: readonly Point2[], plot: readonly Point2[]) => number,
): ContextTreatment {
  if (!overlaps(footprint.outer, plot)) return 'plain';
  const own = Math.abs(areaOf([{ outer: footprint.outer, holes: footprint.holes }]));
  if (own <= 0) return 'conflicting';
  return sharedWith(footprint.outer, plot) / own >= REPLACED_FRACTION ? 'replaced' : 'conflicting';
}
