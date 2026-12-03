import { describe, expect, it } from 'vitest';
import type { Point2 } from '@sitelens/domain';
import { evaluateScenario } from './evaluate';
import { makeScenario, rectangle } from './test-fixtures';

/**
 * Winding direction and which vertex a ring starts at are representation, not
 * geometry. `docs/ENGINE.md` says so, and an adversarial sweep found it was not
 * true: a plot with two vertices half a millimetre apart evaluated to
 * `indeterminate` with two schemes forward and `infeasible` with zero area
 * reversed, because validation ran on the raw ring while the collinearity test
 * divides by edge length. Nineteen of twenty-eight hostile cases flipped.
 */
const reverse = (ring: Point2[]): Point2[] => [...ring].reverse();
const rotate = (ring: Point2[], by: number): Point2[] => [...ring.slice(by), ...ring.slice(0, by)];

function summarise(plotLocal: Point2[]) {
  const assessment = evaluateScenario(makeScenario({ plotLocal }));
  return {
    verdict: assessment.verdict,
    plotAreaM2: Number(assessment.plotAreaM2.toFixed(6)),
    schemes: assessment.schemes.length,
    maxGfaM2: Number(assessment.maxGfaM2.toFixed(6)),
    fingerprint: assessment.inputFingerprint,
  };
}

const lShape: Point2[] = [
  { x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 25 },
  { x: 28, y: 25 }, { x: 28, y: 58 }, { x: 0, y: 58 },
];

/** A ring carrying an edge far below the engine's millimetre resolution. */
const nearDuplicate: Point2[] = [
  { x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70.0005, y: 0.0005 },
  { x: 70, y: 50 }, { x: 0, y: 50 },
];

/** Self-crossing, so it must be rejected rather than repaired. */
const bowTie: Point2[] = [
  { x: 0, y: 0 }, { x: 40, y: 40 }, { x: 40, y: 0 }, { x: 0, y: 40 },
];

describe('a plot evaluates the same however it is wound', () => {
  const cases: [string, Point2[]][] = [
    ['rectangle', rectangle(70, 50)],
    ['L shape', lShape],
    ['near-duplicate vertex', nearDuplicate],
    ['self-crossing bow tie', bowTie],
  ];

  for (const [name, ring] of cases) {
    it(`${name}: reversing the ring changes nothing`, () => {
      expect(summarise(reverse(ring))).toEqual(summarise(ring));
    });

    it(`${name}: starting at another vertex changes nothing`, () => {
      const forward = summarise(ring);
      for (let by = 1; by < ring.length; by += 1) {
        expect(summarise(rotate(ring, by)), `rotated by ${by}`).toEqual(forward);
      }
    });
  }

  it('actually evaluates the ring it is given', () => {
    // Guards the fixture contract. An earlier version of this file passed the
    // ring under the wrong key, so every case silently evaluated the default
    // rectangle and passed while testing nothing.
    expect(summarise(rectangle(70, 50)).plotAreaM2).toBeCloseTo(3500, 3);
    expect(summarise(rectangle(40, 20)).plotAreaM2).toBeCloseTo(800, 3);
  });

  it('rejects the self-crossing plot rather than scoring it', () => {
    const assessment = evaluateScenario(makeScenario({ plotLocal: bowTie }));
    expect(assessment.verdict).toBe('infeasible');
    expect(assessment.schemes).toHaveLength(0);
  });
});
