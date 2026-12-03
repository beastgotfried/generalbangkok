import { describe, expect, it } from 'vitest';
import type { FloorPlate, Point2 } from '@sitelens/domain';
import { polygonsArea } from '@sitelens/engine';
import { buildEnvelopeOutline, classifyFootprint, polygonsOverlap } from './scene-geometry';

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
  const vertexCount = (plates: FloorPlate[]) =>
    (buildEnvelopeOutline(plates).getAttribute('position')?.count ?? 0);

  it('produces no geometry for an empty envelope', () => {
    expect(vertexCount([])).toBe(0);
  });

  it('collapses levels that repeat an outline into one band', () => {
    // Twenty identical plates describe one prism, so the outline must not grow
    // with floor count.
    expect(vertexCount(taperedPlates(20))).toBe(vertexCount(taperedPlates(3)));
  });

  it('caps contours so a tall envelope cannot become a venetian blind', () => {
    // Every level differs here, which is what the height plane actually
    // produces. Thirty levels must not draw thirty outlines.
    const tall = vertexCount(taperedPlates(30, 0.4));
    const short = vertexCount(taperedPlates(8, 0.4));
    expect(tall).toBeLessThanOrEqual(short);
  });

  it('draws a stepped envelope with more geometry than a prism', () => {
    expect(vertexCount(taperedPlates(8, 0.4))).toBeGreaterThan(vertexCount(taperedPlates(8)));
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
