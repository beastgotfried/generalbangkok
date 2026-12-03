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
