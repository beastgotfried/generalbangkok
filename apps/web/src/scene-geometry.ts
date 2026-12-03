import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FloorPlate, Polygon2 } from '@sitelens/domain';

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
