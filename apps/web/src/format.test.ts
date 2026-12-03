import { describe, expect, it } from 'vitest';
import { comparisonQuantity, limitQuantity } from './format';

describe('limit formatting', () => {
  /*
   * The engine's buildable-area floor is 1e-6 m²: positive, but below the
   * one-decimal display precision. Printed literally, a failing row read
   * "0 m² ≥ 0 m²", which looks like the model contradicting itself instead
   * of a site with no buildable land.
   */
  it('never prints a tiny positive threshold as zero', () => {
    expect(limitQuantity(1e-6, 'm²')).toBe('> 0 m²');
    expect(comparisonQuantity(0, 1e-6, 'm²', 'at-least')).toBe('0 m² > 0 m²');
  });

  it('keeps ordinary limits as ordinary comparisons', () => {
    expect(comparisonQuantity(1.6, 10, 'ratio', 'at-most')).toBe('1.6× ≤ 10×');
    expect(comparisonQuantity(6, 7, 'count', 'at-least')).toBe('6 ≥ 7');
    expect(comparisonQuantity(30, null, 'm²', 'informational')).toBe('30 m²');
    expect(comparisonQuantity(null, 2, 'm', 'at-least')).toBe('Unconfirmed ≥ 2 m');
  });
});
