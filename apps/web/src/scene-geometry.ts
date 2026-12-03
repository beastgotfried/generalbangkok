import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FloorPlate, LandUseArea, LonLat, Point2, Polygon2 } from '@sitelens/domain';
import { boundsOverlap, pointInRing, project, ringArea, ringBounds } from '@sitelens/engine';
import { LAND_USE_COLOR } from './land-use-style';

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

/**
 * Mapped land use on the flat ground, in the same local metre frame as the
 * buildings. Preserve holes and source order, including overlapping regions;
 * untagged ground gets no geometry. Vertex colours keep this in one mesh.
 */
export function buildLandUseGeometry(areas: readonly LandUseArea[] | null | undefined, origin: LonLat): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const area of areas ?? []) {
    const outer = area.rings[0];
    if (!outer || outer.length < 3) continue;
    const projectedOuter = outer.map(point => project(point, origin));
    if (ringArea(projectedOuter) <= 1e-4) continue;
    const projectedHoles = area.rings
      .slice(1)
      .map(ring => ring.map(point => project(point, origin)))
      .filter(ring => ring.length >= 3 && ringArea(ring) > 1e-4);
    const geometry = new THREE.ShapeGeometry(makeShape({
      outer: projectedOuter,
      holes: projectedHoles,
    }));
    const position = geometry.getAttribute('position');
    if (!position || position.count === 0) {
      geometry.dispose();
      continue;
    }
    const color = new THREE.Color(LAND_USE_COLOR[area.class] ?? LAND_USE_COLOR.other);
    const count = position.count;
    const colors = new Float32Array(count * 3);
    for (let vertex = 0; vertex < count; vertex += 1) color.toArray(colors, vertex * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
  }
  const geometry = mergeAndDispose(parts);
  geometry.rotateX(-Math.PI / 2);
  // Above the base plane (-0.05 m), below roads (0.09 m) and study markings.
  geometry.translate(0, 0.01, 0);
  return geometry;
}

/** Retain every floor outline and hole. The renderer never derives a new floor area. */
export function buildPlateGeometry(plate: FloorPlate): THREE.BufferGeometry {
  /*
   * A plate with no ring has nothing to extrude. ExtrudeGeometry treats the
   * empty shape list as a malformed argument and the whole canvas goes dark
   * with it, so an empty plate returns an empty geometry instead: the study
   * stays visible and the missing plate is visible as missing.
   */
  const shapes = plate.polygons.filter(polygon => polygon.outer.length >= 3).map(makeShape);
  if (shapes.length === 0) return new THREE.BufferGeometry();
  const geometry = new THREE.ExtrudeGeometry(shapes, {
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

/**
 * Whether two closed rings share any area. Used to tell existing buildings that
 * fall inside a study boundary from untouched context, so an overlap reads as
 * information rather than as the proposal clipping through something.
 */
export function polygonsOverlap(left: readonly Point2[], right: readonly Point2[]): boolean {
  if (left.length < 3 || right.length < 3) return false;
  const leftBox = ringBounds(left);
  const rightBox = ringBounds(right);
  if (!leftBox || !rightBox || !boundsOverlap(leftBox, rightBox)) return false;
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

/** Sample cap for a tall envelope, so the shell stays a drawing and not a blind. */
const MAX_ENVELOPE_CONTOURS = 8;
/** The key loops sit this far proud of the shell so they never sink into it. */
const LOOP_STANDOFF_M = 0.3;

/** The drawn envelope: one translucent closed volume plus its three key loops. */
export interface EnvelopeGeometry {
  shell: THREE.BufferGeometry;
  loops: THREE.BufferGeometry;
}

/**
 * Maximum buildable volume, drawn as a translucent shell rather than a cage.
 *
 * The height plane steps the envelope back at every floor, so a hairline
 * outline per level read as a venetian blind and as line garbage beside the
 * massing. Levels that repeat an outline collapse into one band, a tall stack
 * is sampled down to a bounded number of contours (always keeping the base and
 * the top), and each band becomes one closed tier of the shell, so the eye
 * reads one volume. Three loops - base, first step-back, and top - carry the
 * silhouette as crisp lines over the shell. The base and top silhouettes are
 * exact; the sampled wall between them is a drawing choice, never a change to
 * the assessed envelope. The shell wraps the proposal, so it is drawn
 * translucent and depth-tested to stay distinct without ever hiding it.
 */
export function buildEnvelopeOutline(plates: readonly FloorPlate[]): EnvelopeGeometry {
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

  const tiers: THREE.BufferGeometry[] = [];
  for (let order = 0; order < sampled.length; order += 1) {
    const current = sampled[order]!;
    // A duplicated sample contributes nothing; skip it rather than extrude a
    // zero-height tier that would z-fight the tier above it.
    const spanTopM = sampled[order + 1]?.plate.elevationM ?? current.topM;
    const depthM = spanTopM - current.plate.elevationM;
    if (depthM <= 0) continue;
    const tier = new THREE.ExtrudeGeometry(current.plate.polygons.map(makeShape), {
      depth: depthM, bevelEnabled: false, steps: 1, curveSegments: 1,
    });
    tier.rotateX(-Math.PI / 2);
    tier.translate(0, current.plate.elevationM, 0);
    tiers.push(tier);
  }

  // Holes stay out of the loops on purpose: a courtyard loop inside the shell
  // reads as another dangling strand, and the translucent tier walls already
  // carry the court. Include every buildable island polygon so split concave
  // plots keep complete silhouette loops.
  const positions: number[] = [];
  const pushPlateLoops = (plate: FloorPlate | undefined, y: number) => {
    if (!plate) return;
    for (const polygon of plate.polygons) {
      if (polygon.outer.length >= 3) pushLoop(positions, polygon.outer, y);
    }
  };
  if (sampled[0]) pushPlateLoops(sampled[0].plate, sampled[0].plate.elevationM + LOOP_STANDOFF_M);
  if (sampled[1]) pushPlateLoops(sampled[1].plate, sampled[1].plate.elevationM + LOOP_STANDOFF_M);
  const top = plates[plates.length - 1];
  if (top) pushPlateLoops(top, top.elevationM + top.heightM + LOOP_STANDOFF_M);
  const loops = new THREE.BufferGeometry();
  loops.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

  return { shell: mergeAndDispose(tiers), loops };
}

/**
 * Fake the ambient occlusion a renderer would pay real passes for: darken
 * vertices near y = 0 and fade to the material colour over `fadeHeightM`
 * metres, so every mass meets the ground along a contact line instead of
 * floating on it. One pass over vertex positions, no textures and no extra
 * draw calls.
 */
export function applyGroundContact(
  geometry: THREE.BufferGeometry,
  fadeHeightM = 6,
  contactShade = 0.5,
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const count = position?.count ?? 0;
  const colors = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const height = position!.getY(vertex);
    const shade = 1 - contactShade * (1 - Math.min(Math.max(height / fadeHeightM, 0), 1));
    colors[vertex * 3] = shade;
    colors[vertex * 3 + 1] = shade;
    colors[vertex * 3 + 2] = shade;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/**
 * Dash distances for `LineDashedMaterial`, computed the way `Line` computes
 * them but here at build time, so the attribute exists on the first frame.
 * Waiting for a mount effect left the first frames undashed and, on some
 * drivers, the attribute went missing entirely and the dashes read as solid
 * white strands. Float32Array, because this three build throws on Float64
 * vertex attributes mid-frame, which aborted the whole render pass.
 */
export function applyLineDashDistances(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const count = position?.count ?? 0;
  const distances = new Float32Array(count);
  let distance = 0;
  for (let vertex = 0; vertex < count; vertex += 1) {
    if (vertex > 0) {
      distance += Math.hypot(
        position!.getX(vertex) - position!.getX(vertex - 1),
        position!.getY(vertex) - position!.getY(vertex - 1),
        position!.getZ(vertex) - position!.getZ(vertex - 1),
      );
    }
    distances[vertex] = distance;
  }
  geometry.setAttribute('lineDistance', new THREE.BufferAttribute(distances, 1));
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
