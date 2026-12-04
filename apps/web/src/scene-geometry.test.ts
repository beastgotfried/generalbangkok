import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { FloorPlate, LandUseArea, LonLat, Point2 } from '@sitelens/domain';
import { polygonsArea, unproject } from '@sitelens/engine';
import { applyGroundContact, applyLineDashDistances, buildingTintHex, buildEnvelopeOutline, buildLandUseGeometry, buildPlateGeometry, classifyFootprint, floorPlateOutlineKey, makeShape, polygonsOverlap, splitRoofAndWalls } from './scene-geometry';
import { LAND_USE_COLOR } from './land-use-style';

const box = (x0: number, y0: number, x1: number, y1: number): Point2[] =>
  [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

describe('mapped land use in 3D', () => {
  const origin: LonLat = [100.528, 13.7285];
  const area = (klass: LandUseArea['class'], rings: Point2[][]): LandUseArea => ({
    id: `synthetic-${klass}`, class: klass, sourceTag: klass,
    rings: rings.map(ring => ring.map(point => unproject(point, origin))),
    provenance: { sourceId: 'test', method: 'synthetic', evidence: 'assumed', note: 'Synthetic display test geometry.' },
  });

  it('keeps holes, concave boundaries and unmapped ground out of the color layer', () => {
    const geometry = buildLandUseGeometry([
      area('residential', [box(0, 0, 20, 20), box(5, 5, 15, 15)]),
      area('commercial', [[{ x: 30, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 5 }, { x: 35, y: 5 }, { x: 35, y: 20 }, { x: 30, y: 20 }]]),
    ], origin);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    const covers = (east: number, north: number) => new THREE.Raycaster(
      new THREE.Vector3(east, 10, -north), new THREE.Vector3(0, -1, 0),
    ).intersectObject(mesh).length > 0;
    expect(covers(2, 18)).toBe(true);
    expect(covers(10, 10), 'the courtyard stays uncolored').toBe(false);
    expect(covers(32, 18), 'north maps to negative scene Z').toBe(true);
    expect(covers(45, 15), 'the concave notch stays uncolored').toBe(false);
    expect(covers(25, 10), 'no inferred fill between mapped regions').toBe(false);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.y).toBeGreaterThan(-0.05);
    expect(geometry.boundingBox!.max.y).toBeLessThan(0.09);
    material.dispose();
    geometry.dispose();
  });

  it('retains the map palette for each region after batching', () => {
    const geometry = buildLandUseGeometry([
      area('residential', [box(0, 0, 10, 10)]),
      area('commercial', [box(20, 0, 30, 10)]),
    ], origin);
    const positions = geometry.getAttribute('position');
    const colors = geometry.getAttribute('color');
    expect(colors.count).toBe(positions.count);
    expect(geometry.groups).toHaveLength(0);
    for (let vertex = 0; vertex < positions.count; vertex += 1) {
      const klass = positions.getX(vertex) < 15 ? 'residential' : 'commercial';
      expect(`#${new THREE.Color().fromBufferAttribute(colors, vertex).getHexString()}`).toBe(LAND_USE_COLOR[klass]);
    }
    geometry.dispose();
  });

  it('accepts a closed ring whose first vertex is repeated', () => {
    const closed = buildLandUseGeometry([area('green', [[
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 },
    ]])], origin);
    expect(closed.getAttribute('position')?.count ?? 0).toBeGreaterThan(0);
    closed.dispose();
  });

  it('does not fabricate regions for absent or collapsed outer rings', () => {
    for (const areas of [
      [],
      [area('residential', []), area('commercial', [[{ x: 0, y: 0 }, { x: 1, y: 1 }]])],
      [area('commercial', [[{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }]])],
    ]) {
      const geometry = buildLandUseGeometry(areas, origin);
      expect(geometry.getAttribute('position')?.count ?? 0).toBe(0);
      geometry.dispose();
    }
  });

  it('clips overlapping land-use polygons so every ground point belongs to at most one class with exact legend colors', () => {
    // Source order: residential (base) < commercial (partial overlap) < green (nested pocket).
    const geometry = buildLandUseGeometry([
      area('residential', [box(0, 0, 30, 20)]),
      area('commercial', [box(15, 0, 40, 20)]),
      area('green', [box(5, 5, 10, 15)]),
    ], origin);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    const colors = geometry.getAttribute('color');

    const sampleAt = (east: number, north: number) => {
      const hits = new THREE.Raycaster(
        new THREE.Vector3(east, 10, -north), new THREE.Vector3(0, -1, 0),
      ).intersectObject(mesh);
      const faceColors = hits.map(hit => {
        const a = hit.face!.a;
        return `#${new THREE.Color().fromBufferAttribute(colors, a).getHexString()}`;
      });
      return { count: hits.length, faceColors };
    };

    // Unclipped residential part (interior points off triangle diagonals)
    expect(sampleAt(2.3, 10.7)).toEqual({ count: 1, faceColors: [LAND_USE_COLOR.residential] });
    // Nested green pocket inside residential: must produce 1 hit (green), never residential
    expect(sampleAt(7.1, 10.7)).toEqual({ count: 1, faceColors: [LAND_USE_COLOR.green] });
    // Partial overlap zone: higher-order commercial wins with 1 hit, never residential
    expect(sampleAt(20.3, 10.7)).toEqual({ count: 1, faceColors: [LAND_USE_COLOR.commercial] });
    // Pure commercial zone
    expect(sampleAt(35.3, 10.7)).toEqual({ count: 1, faceColors: [LAND_USE_COLOR.commercial] });
    // Unmapped ground stays empty
    expect(sampleAt(50.3, 10.7)).toEqual({ count: 0, faceColors: [] });

    // Every vertex retains an exact legend palette color
    const allowed = new Set([LAND_USE_COLOR.residential, LAND_USE_COLOR.commercial, LAND_USE_COLOR.green]);
    for (let vertex = 0; vertex < colors.count; vertex += 1) {
      const hex = `#${new THREE.Color().fromBufferAttribute(colors, vertex).getHexString()}`;
      expect(allowed.has(hex)).toBe(true);
    }

    material.dispose();
    geometry.dispose();
  });

  it('includes polygon holes in floorPlateOutlineKey so courtyard changes are not collapsed', () => {
    const withCourt: FloorPlate = {
      level: 1, elevationM: 0, heightM: 3.2, areaM2: 300,
      polygons: [{ outer: box(0, 0, 20, 20), holes: [box(5, 5, 15, 15)] }],
    };
    const withoutCourt: FloorPlate = {
      level: 2, elevationM: 3.2, heightM: 3.2, areaM2: 400,
      polygons: [{ outer: box(0, 0, 20, 20), holes: [] }],
    };
    const smallerCourt: FloorPlate = {
      level: 3, elevationM: 6.4, heightM: 3.2, areaM2: 364,
      polygons: [{ outer: box(0, 0, 20, 20), holes: [box(7, 7, 13, 13)] }],
    };
    expect(floorPlateOutlineKey(withCourt)).not.toBe(floorPlateOutlineKey(withoutCourt));
    expect(floorPlateOutlineKey(withCourt)).not.toBe(floorPlateOutlineKey(smallerCourt));
  });

  it('emits envelope loops for every disjoint island on multi-polygon plates', () => {
    const plate: FloorPlate = {
      level: 1,
      elevationM: 0,
      heightM: 3.5,
      areaM2: 200,
      polygons: [
        { outer: box(0, 0, 10, 10), holes: [] },
        { outer: box(25, 0, 35, 10), holes: [] },
      ],
    };
    const outline = buildEnvelopeOutline([plate]);
    const pos = outline.loops.getAttribute('position');
    let hasRightIsland = false;
    for (let i = 0; i < pos.count; i += 1) {
      if (pos.getX(i) >= 24.5) { hasRightIsland = true; break; }
    }
    expect(hasRightIsland).toBe(true);
    outline.shell.dispose();
    outline.loops.dispose();
  });
});

/**
 * Marking existing buildings that stand inside a study boundary depends
 * entirely on this test. It was found by eye on the courtyard study, where a
 * mapped building occupying the court read as the massing clipping through
 * scenery, so it gets a test rather than another visual check.
 */
describe('polygonsOverlap', () => {
  const plot = box(0, 0, 10, 10);

  it('detects a building whose edges cross the boundary', () => {
    expect(polygonsOverlap(box(5, 5, 15, 15), plot)).toBe(true);
  });

  it('detects a building wholly inside the boundary', () => {
    expect(polygonsOverlap(box(2, 2, 4, 4), plot)).toBe(true);
  });

  it('detects a boundary wholly inside a building', () => {
    expect(polygonsOverlap(box(-5, -5, 20, 20), plot)).toBe(true);
  });

  it('rejects a building that is clear of the boundary', () => {
    expect(polygonsOverlap(box(20, 20, 30, 30), plot)).toBe(false);
  });

  it('rejects a building that only shares an edge', () => {
    // Touching is adjacency, not a conflict. Flagging neighbours across a party
    // wall would mark half of Silom.
    expect(polygonsOverlap(box(10, 0, 20, 10), plot)).toBe(false);
  });

  it('is symmetric', () => {
    const building = box(5, 5, 15, 15);
    expect(polygonsOverlap(building, plot)).toBe(polygonsOverlap(plot, building));
  });

  it('treats a degenerate ring as no overlap rather than throwing', () => {
    expect(polygonsOverlap([{ x: 0, y: 0 }, { x: 1, y: 1 }], plot)).toBe(false);
    expect(polygonsOverlap([], plot)).toBe(false);
  });
});

/** Plates shrinking by `step` each level, as the road height plane produces. */
function taperedPlates(count: number, step = 0): FloorPlate[] {
  return Array.from({ length: count }, (_, index) => {
    const inset = index * step;
    return {
      level: index + 1,
      elevationM: index * 3,
      heightM: 3,
      polygons: [{ outer: box(inset, inset, 40 - inset, 30 - inset), holes: [] }],
      areaM2: (40 - 2 * inset) * (30 - 2 * inset),
    };
  });
}

describe('buildEnvelopeOutline', () => {
  const shellVertexCount = (plates: FloorPlate[]) =>
    (buildEnvelopeOutline(plates).shell.getAttribute('position')?.count ?? 0);
  const loopVertexCount = (plates: FloorPlate[]) =>
    (buildEnvelopeOutline(plates).loops.getAttribute('position')?.count ?? 0);

  it('produces no geometry for an empty envelope', () => {
    expect(shellVertexCount([])).toBe(0);
    expect(loopVertexCount([])).toBe(0);
  });

  it('collapses levels that repeat an outline into one band', () => {
    // Twenty identical plates describe one prism, so the shell and its loops
    // must not grow with floor count.
    expect(shellVertexCount(taperedPlates(20))).toBe(shellVertexCount(taperedPlates(3)));
    expect(loopVertexCount(taperedPlates(20))).toBe(loopVertexCount(taperedPlates(3)));
  });

  it('caps contours so a tall envelope cannot become a venetian blind', () => {
    // Every level differs here, which is what the height plane actually
    // produces. Thirty levels must not build thirty shell tiers.
    const tall = shellVertexCount(taperedPlates(30, 0.4));
    const short = shellVertexCount(taperedPlates(8, 0.4));
    expect(tall).toBeLessThanOrEqual(short);
  });

  it('draws a stepped envelope with more geometry than a prism', () => {
    expect(shellVertexCount(taperedPlates(8, 0.4))).toBeGreaterThan(shellVertexCount(taperedPlates(8)));
  });

  it('always carries the top loop above the last floor', () => {
    const { loops } = buildEnvelopeOutline(taperedPlates(3));
    const positions = loops.getAttribute('position');
    let highest = -Infinity;
    for (let index = 0; index < positions.count; index += 1) highest = Math.max(highest, positions.getY(index));
    // Three metres per floor plus the loop standoff that keeps the loop
    // proud of the shell surface.
    expect(highest).toBeCloseTo(3 * 3 + 0.3);
  });
});

describe('applyGroundContact', () => {
  const groundFadeGeometry = (): THREE.BufferGeometry => new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 3, 0, 0, 9, 0], 3),
  );

  it('darkens ground-level vertices and leaves tall ones alone', () => {
    const geometry = applyGroundContact(groundFadeGeometry(), 6, 0.5);
    const colors = geometry.getAttribute('color');
    expect(colors).toBeTruthy();
    expect(colors.getX(0)).toBeCloseTo(0.5); // at the ground, full contact shade
    expect(colors.getX(1)).toBeCloseTo(0.75); // mid-fade, halfway back to clean
    expect(colors.getX(2)).toBeCloseTo(1); // above the fade height, untouched
  });

  it('leaves a geometry with no position attribute read-only unbroken', () => {
    const geometry = applyGroundContact(new THREE.BufferGeometry(), 6, 0.5);
    expect(geometry.getAttribute('color')).toBeTruthy();
    expect((geometry.getAttribute('position') as THREE.BufferAttribute | undefined)?.count).toBeUndefined();
  });
});

describe('applyLineDashDistances', () => {
  it('accumulates the length of every segment in draw order', () => {
    const geometry = new THREE.BufferGeometry().setAttribute(
      'position', new THREE.Float32BufferAttribute([
        0, 0, 0, 3, 0, 0, 3, 4, 0, 0, 4, 0,
      ], 3),
    );
    applyLineDashDistances(geometry);
    const distances = geometry.getAttribute('lineDistance');
    expect(distances).toBeTruthy();
    expect(distances.getX(0)).toBeCloseTo(0);
    expect(distances.getX(1)).toBeCloseTo(3);
    expect(distances.getX(2)).toBeCloseTo(7);
    expect(distances.getX(3)).toBeCloseTo(10);
  });

  it('keeps a vertexless geometry harmless', () => {
    const geometry = new THREE.BufferGeometry();
    applyLineDashDistances(geometry);
    expect(geometry.getAttribute('lineDistance')).toBeTruthy();
    expect((geometry.getAttribute('lineDistance') as THREE.BufferAttribute).count).toBe(0);
  });
});

describe('classifyFootprint', () => {
  const square = (cx: number, cy: number, size: number): Point2[] => {
    const h = size / 2;
    return [
      { x: cx - h, y: cy - h }, { x: cx + h, y: cy - h },
      { x: cx + h, y: cy + h }, { x: cx - h, y: cy + h },
    ];
  };
  const plot = square(0, 0, 100);
  const ringArea = (ring: readonly Point2[]) =>
    Math.abs(polygonsArea([{ outer: ring as Point2[], holes: [] }]));
  const classify = (outer: Point2[], shared: number) => classifyFootprint(
    { outer, holes: [] }, plot, polygonsOverlap,
    rings => ringArea(rings[0]!.outer),
    () => shared,
  );

  it('leaves a building clear of the boundary alone', () => {
    // Far away: never drawn twice, never outlined.
    expect(classify(square(400, 400, 20), 0)).toBe('plain');
  });

  it('outlines a building the study replaces', () => {
    const inside = square(0, 0, 20);
    const own = Math.abs(ringArea(inside));
    expect(classify(inside, own)).toBe('replaced');
  });

  it('keeps a building the study only clips solid', () => {
    const straddling = square(50, 0, 20);
    const own = Math.abs(ringArea(straddling));
    expect(classify(straddling, own * 0.5)).toBe('conflicting');
  });

  it('gives every building exactly one treatment', () => {
    // The defect was a building counted as both plain and conflicting, which
    // drew it twice: the copies z-fought and hid the outline beneath.
    const cases: [Point2[], number][] = [
      [square(400, 400, 20), 0],
      [square(0, 0, 20), Math.abs(ringArea(square(0, 0, 20)))],
      [square(50, 0, 20), Math.abs(ringArea(square(50, 0, 20))) * 0.5],
      [square(49, 49, 4), Math.abs(ringArea(square(49, 49, 4))) * 0.25],
    ];
    const seen = cases.map(([outer, shared]) => classify(outer, shared));
    for (const treatment of seen) {
      expect(['plain', 'replaced', 'conflicting']).toContain(treatment);
    }
    expect(seen.filter(t => t === 'plain')).toHaveLength(1);
  });

  it('treats a degenerate footprint as a conflict rather than dropping it', () => {
    const line: Point2[] = [{ x: -5, y: 0 }, { x: 5, y: 0 }, { x: -5, y: 0 }];
    expect(classify(line, 0)).toBe('conflicting');
  });
});

describe('buildPlateGeometry', () => {
  /*
   * A plate with no ring used to reach ExtrudeGeometry as an empty shape
   * list, which throws inside the renderer: one malformed plate blanked the
   * whole canvas. An empty plate must stay an empty drawable, not an error.
   */
  it('returns an empty geometry for a plate with no usable ring', () => {
    const plate: FloorPlate = {
      level: 1, elevationM: 0, heightM: 3.2, areaM2: 0,
      polygons: [
        { outer: [], holes: [] },
        { outer: [{ x: 0, y: 0 }, { x: 10, y: 0 }], holes: [] },
      ],
    };
    const geometry = buildPlateGeometry(plate);
    expect(geometry.getAttribute('position')).toBeUndefined();
    geometry.dispose();
  });

  it('extrudes a real plate at its own elevation', () => {
    const plate: FloorPlate = {
      level: 3, elevationM: 6.4, heightM: 3.2, areaM2: 400,
      polygons: [{ outer: box(0, 0, 20, 20), holes: [] }],
    };
    const geometry = buildPlateGeometry(plate);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.y).toBeCloseTo(6.4, 6);
    expect(geometry.boundingBox!.max.y).toBeCloseTo(9.6, 6);
    geometry.dispose();
  });

  it('splits an extruded building into tinted matte roofs and metre-aligned facade walls', () => {
    const raw = new THREE.ExtrudeGeometry(makeShape({ outer: box(0, 0, 20, 15), holes: [] }), {
      depth: 32, bevelEnabled: false, steps: 1, curveSegments: 1,
    });
    raw.rotateX(-Math.PI / 2);
    const tint = buildingTintHex(32, 'commercial', 5);
    expect(tint).toMatch(/^#[0-9a-f]{6}$/i);
    expect(buildingTintHex(55, null, 2)).toMatch(/^#[0-9a-f]{6}$/i);
    const { roofs, walls } = splitRoofAndWalls(raw, tint, 6);
    expect(roofs.getAttribute('position').count).toBeGreaterThan(0);
    expect(walls.getAttribute('position').count).toBeGreaterThan(0);
    const wallUv = walls.getAttribute('uv');
    let maxV = 0;
    for (let i = 0; i < wallUv.count; i += 1) maxV = Math.max(maxV, wallUv.getY(i));
    expect(maxV).toBeCloseTo(32, 3);
    raw.dispose();
    roofs.dispose();
    walls.dispose();
  });
});
