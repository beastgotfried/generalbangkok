import { describe, expect, it } from 'vitest';
import { DEVELOPMENT_TYPES, developmentType, saleableEstimate } from './development-types';

describe('DEVELOPMENT_TYPES', () => {
  it('offers only uses the domain contract distinguishes', () => {
    expect(DEVELOPMENT_TYPES.map(type => type.id)).toEqual(['condominium', 'office']);
  });

  it('states the assumptions behind every preset', () => {
    for (const type of DEVELOPMENT_TYPES) {
      expect(type.assumptions.length).toBeGreaterThan(0);
      expect(type.defaults.use).toBe(type.id);
      expect(type.efficiency).toBeGreaterThan(0);
      expect(type.efficiency).toBeLessThanOrEqual(1);
    }
  });

  it('throws rather than guessing for an unknown use', () => {
    // @ts-expect-error the domain contract has no hotel use yet
    expect(() => developmentType('hotel')).toThrow();
  });
});

describe('saleableEstimate', () => {
  it('converts gross floor area into saleable area and a unit count', () => {
    const estimate = saleableEstimate('condominium', 10_000);
    expect(estimate.efficiency).toBe(0.82);
    expect(estimate.saleableAreaM2).toBeCloseTo(8_200, 6);
    expect(estimate.units).toBe(234);
  });

  it('implies no unit count for a use let by area', () => {
    const estimate = saleableEstimate('office', 10_000);
    expect(estimate.saleableAreaM2).toBeCloseTo(8_500, 6);
    expect(estimate.units).toBeNull();
  });

  it('stays at zero for an empty scheme', () => {
    expect(saleableEstimate('condominium', 0)).toMatchObject({ saleableAreaM2: 0, units: 0 });
  });
});
