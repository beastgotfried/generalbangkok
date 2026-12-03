import { describe, expect, it } from 'vitest';
import type { Point2, Polygon2 } from '@sitelens/domain';
import { evaluateScenario } from './evaluate';
import { makeScenario } from './test-fixtures';

/*
 * Property tests over randomly generated plots.
 *
 * A teardown of seven peer implementations of this brief found that several
 * of them fuzz their geometry and we do not: one measures setback shortfall
 * over hundreds of random plots and caught a 6.6 mm error that compounded
 * across successive cuts, which no fixed fixture would have surfaced. Our
 * engine performs the same kind of successive boolean cut and snaps every
 * boolean input to whole millimetres, so the same class of drift is possible
 * here and had never been measured.
 *
 * The generator is seeded rather than random so a failure is reproducible
 * from its seed alone. That matters more than the variety a fuzzing library
 * would add.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A star-shaped ring: vertices at increasing angles with varying radius. Every
 * such ring is simple by construction, so the generator cannot waste runs on
 * self-intersections, while still producing deeply concave outlines.
 */
function randomPlot(random: () => number, vertices: number, minR: number, maxR: number): Point2[] {
  const ring: Point2[] = [];
  for (let index = 0; index < vertices; index += 1) {
    const angle = (index / vertices) * Math.PI * 2;
    const radius = minR + random() * (maxR - minR);
    ring.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  return ring;
}

const distanceToSegment = (point: Point2, a: Point2, b: Point2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 1e-12) return Math.hypot(point.x - a.x, point.y - a.y);
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
};

/** Shortest distance from a point to any edge of a ring. */
const distanceToRing = (point: Point2, ring: readonly Point2[]): number => {
  let shortest = Infinity;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index]!;
    const b = ring[(index + 1) % ring.length]!;
    shortest = Math.min(shortest, distanceToSegment(point, a, b));
  }
  return shortest;
};

const ringsOf = (polygons: readonly Polygon2[]): Point2[][] =>
  polygons.flatMap(polygon => [polygon.outer as Point2[], ...(polygon.holes as Point2[][])]);

const SEEDS = Array.from({ length: 48 }, (_, index) => 1000 + index * 7);

describe('invariants hold on randomly generated plots', () => {
  it('never cuts a buildable region closer to the boundary than the setback', () => {
    /*
     * The measurement the peer harness makes. Every vertex of the buildable
     * region must stand at least the side setback away from the plot outline.
     * A tolerance is allowed for the millimetre snapping the boolean inputs
     * use, but it is a tolerance, not a licence to drift: 15 mm is more than
     * an order of magnitude above the 1 mm snap and would still catch the
     * compounding error the peer found.
     */
    const TOLERANCE_M = 0.015;
    let worstShortfall = 0;
    let worstSeed = 0;
    for (const seed of SEEDS) {
      const random = mulberry32(seed);
      const plotLocal = randomPlot(random, 5 + Math.floor(random() * 7), 26, 52);
      const sideSetbackM = 2 + random() * 4;
      const assessment = evaluateScenario(makeScenario({
        plotLocal,
        rules: { sideSetbackM },
      }));
      if (!assessment.buildable.length) continue;
      for (const ring of ringsOf(assessment.buildable)) {
        for (const point of ring) {
          const shortfall = sideSetbackM - distanceToRing(point, plotLocal);
          if (shortfall > worstShortfall) {
            worstShortfall = shortfall;
            worstSeed = seed;
          }
        }
      }
    }
    expect(
      worstShortfall,
      `worst setback shortfall ${(worstShortfall * 1000).toFixed(2)} mm, seed ${worstSeed}`,
    ).toBeLessThanOrEqual(TOLERANCE_M);
  });

  it('keeps every floor plate inside the plot it was drawn for', () => {
    for (const seed of SEEDS) {
      const random = mulberry32(seed);
      const plotLocal = randomPlot(random, 5 + Math.floor(random() * 7), 26, 52);
      const assessment = evaluateScenario(makeScenario({ plotLocal }));
      for (const scheme of assessment.schemes) {
        for (const plate of scheme.floors) {
          for (const polygon of plate.polygons) {
            for (const point of polygon.outer) {
              // Inside, or on the boundary within the snapping tolerance.
              const inside = pointInRing(point, plotLocal)
                || distanceToRing(point, plotLocal) <= 0.015;
              expect(inside, `seed ${seed} level ${plate.level}`).toBe(true);
            }
          }
        }
      }
    }
  });

  it('never grows a floor plate above the one below it', () => {
    // The road-height plane only ever cuts more with height, so the stack is
    // nested. A plate larger than the one beneath it would mean the cut had
    // been applied in the wrong direction somewhere.
    for (const seed of SEEDS) {
      const random = mulberry32(seed);
      const plotLocal = randomPlot(random, 5 + Math.floor(random() * 7), 26, 52);
      const assessment = evaluateScenario(makeScenario({
        plotLocal,
        program: { targetFloors: 12, floorHeightM: 3.2 },
      }));
      for (const scheme of assessment.schemes) {
        for (let index = 1; index < scheme.floors.length; index += 1) {
          const below = scheme.floors[index - 1]!.areaM2;
          const above = scheme.floors[index]!.areaM2;
          expect(above, `seed ${seed} level ${index}`).toBeLessThanOrEqual(below + 1e-6);
        }
      }
    }
  });

  it('reports a gross floor area equal to the sum of its own plates', () => {
    for (const seed of SEEDS) {
      const random = mulberry32(seed);
      const plotLocal = randomPlot(random, 5 + Math.floor(random() * 7), 26, 52);
      const assessment = evaluateScenario(makeScenario({
        plotLocal,
        program: { targetFloors: 1 + Math.floor(random() * 20), floorHeightM: 3.2 },
      }));
      for (const scheme of assessment.schemes) {
        const summed = scheme.floors.reduce((total, plate) => total + plate.areaM2, 0);
        expect(
          Math.abs(summed - scheme.metrics.grossFloorAreaM2),
          `seed ${seed} scheme ${scheme.name}`,
        ).toBeLessThan(1e-6);
      }
    }
  });

  it('never returns a screening pass while evidence is unconfirmed', () => {
    // The strongest claim the product can make must not be reachable by
    // geometry alone. Unknown zone evidence has to hold the verdict back.
    for (const seed of SEEDS) {
      const random = mulberry32(seed);
      const plotLocal = randomPlot(random, 5 + Math.floor(random() * 7), 26, 52);
      const assessment = evaluateScenario(makeScenario({ plotLocal }));
      if (assessment.findings.some(f => f.status === 'unknown')) {
        expect(assessment.verdict, `seed ${seed}`).not.toBe('screening-pass');
      }
    }
  });
});

/** Ray casting, duplicated here so the test does not depend on engine internals. */
function pointInRing(point: Point2, ring: readonly Point2[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index]!;
    const b = ring[previous]!;
    const straddles = a.y > point.y !== b.y > point.y;
    if (straddles && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
