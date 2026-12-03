import { describe, expect, it } from 'vitest';
import { allocateRounded } from './ledger';

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

describe('allocateRounded', () => {
  it('makes the shipped default ledger add up', () => {
    // Seven plates of 1619.822468 m2. Rounding each independently gave rows
    // summing to 11,338.6 beneath a total of 11,338.8.
    const plates = Array.from({ length: 7 }, () => 1619.822468);
    const shown = allocateRounded(plates, 0);
    expect(sum(shown)).toBe(Math.round(sum(plates)));
  });

  it('keeps the column equal to the rounded total for any input', () => {
    const cases: number[][] = [
      [1, 1, 1],
      [0.05, 0.05, 0.05, 0.05],
      [100.4, 100.4, 100.4],
      [1619.82, 1430.11, 980.49, 12.5],
      [0.5],
      [1e5 + 0.5, 1e5 + 0.5],
    ];
    for (const values of cases) {
      for (const decimals of [0, 1, 2]) {
        const shown = allocateRounded(values, decimals);
        const scale = 10 ** decimals;
        expect(
          Math.round(sum(shown) * scale),
          `${values.join(',')} at ${decimals}dp`,
        ).toBe(Math.round(sum(values) * scale));
      }
    }
  });

  it('never moves a row more than one step from its own rounding', () => {
    const values = [1619.822468, 1619.822468, 1619.822468, 1619.822468];
    const shown = allocateRounded(values, 0);
    for (let index = 0; index < values.length; index += 1) {
      expect(Math.abs(shown[index]! - values[index]!)).toBeLessThanOrEqual(1);
    }
  });

  it('returns the same count it was given, in order', () => {
    const shown = allocateRounded([10.4, 20.4, 30.4], 0);
    expect(shown).toHaveLength(3);
    expect(shown[0]).toBeLessThanOrEqual(11);
    expect(shown[2]).toBeGreaterThanOrEqual(30);
  });

  it('handles an empty ledger', () => {
    expect(allocateRounded([], 0)).toEqual([]);
  });
});
