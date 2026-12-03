import { describe, expect, it } from 'vitest';
import { evaluateScenario, MIN_USABLE_PLATE_AREA_M2 } from './evaluate';
import { makeScenario, rectangle } from './test-fixtures';

/**
 * The product's central promise is that the numbers reconcile. A floor ledger
 * a reader can add up is the whole reason the ledger exists, so these hold
 * across the control surface rather than at one convenient input.
 */
describe('every scheme adds up, at every setting', () => {
  const uses = ['condominium', 'office'] as const;
  const plots = [rectangle(45, 60), rectangle(90, 70), rectangle(30, 110)];

  it('reports a gross floor area equal to the sum of its own plates', () => {
    for (const use of uses) {
      for (const plotLocal of plots) {
        for (const targetFloors of [1, 7, 20, 30]) {
          const assessment = evaluateScenario(makeScenario({
            plotLocal, program: { use, targetFloors, floorHeightM: 3.2 },
          }));
          for (const scheme of assessment.schemes) {
            const summed = scheme.floors.reduce((total, plate) => total + plate.areaM2, 0);
            expect(
              Math.abs(summed - scheme.metrics.grossFloorAreaM2),
              `${use}/${targetFloors}/${scheme.name}`,
            ).toBeLessThan(1e-6);
            expect(scheme.floors.length, `${use}/${targetFloors} floor count`)
              .toBe(scheme.metrics.floors);
          }
        }
      }
    }
  });

  it('never books a plate below the usable minimum as a storey', () => {
    for (const targetFloors of [7, 20, 30]) {
      const assessment = evaluateScenario(makeScenario({
        program: { targetFloors, floorHeightM: 3.2 },
      }));
      for (const scheme of assessment.schemes) {
        for (const plate of scheme.floors) {
          expect(plate.areaM2, `${scheme.name} level ${plate.level}`)
            .toBeGreaterThanOrEqual(MIN_USABLE_PLATE_AREA_M2);
        }
      }
    }
  });

  it('keeps gross floor area inside the floor-area-ratio budget it reports', () => {
    // Raising the usable-plate floor let the search pick a wider massing, so
    // GFA can rise. It may never rise past the budget the same screen states.
    for (const targetFloors of [7, 20, 30]) {
      const assessment = evaluateScenario(makeScenario({
        program: { targetFloors, floorHeightM: 3.2 },
      }));
      const plotAreaM2 = assessment.schemes[0]?.metrics.plotAreaM2;
      if (plotAreaM2 === undefined) continue;
      const farBudget = assessment.schemes[0]!.metrics.plotAreaM2 * 7;
      for (const scheme of assessment.schemes) {
        expect(scheme.metrics.grossFloorAreaM2, `${scheme.name} at ${targetFloors}`)
          .toBeLessThanOrEqual(farBudget + 1e-6);
      }
    }
  });
});
