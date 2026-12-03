import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { FloorPlate, Point2 } from '@sitelens/domain';
import { polygonsArea } from '@sitelens/engine';
import { applyGroundContact, applyLineDashDistances, buildEnvelopeOutline, classifyFootprint, polygonsOverlap } from './scene-geometry';

const box = (x0: number, y0: number, x1: number, y1: number): Point2[] =>
  [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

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
