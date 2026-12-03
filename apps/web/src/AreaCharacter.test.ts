import { describe, expect, it } from 'vitest';
import type { LandUseArea, LandUseClass, LonLat } from '@sitelens/domain';
import { siteContext } from '@sitelens/data';
import {
  CHARACTER_RADIUS_M, MIN_MAPPED_SHARE, programFit, readCharacter,
} from './AreaCharacter';

/*
 * A square of mapped land centred on the origin, sized in rough degrees. One
 * degree of latitude is about 111 km, and that is close enough here: the test
 * cares which class a sample lands in, not where the metre falls.
 */
const DEGREES_PER_M = 1 / 111_000;
const origin: LonLat = [100.5285, 13.7285];

function square(id: string, klass: LandUseClass, halfWidthM: number, offsetM = 0): LandUseArea {
  const half = halfWidthM * DEGREES_PER_M;
  const shift = offsetM * DEGREES_PER_M;
  const [lon, lat] = origin;
  return {
    id,
    class: klass,
    sourceTag: klass,
    rings: [[
      [lon - half + shift, lat - half],
      [lon + half + shift, lat - half],
      [lon + half + shift, lat + half],
      [lon - half + shift, lat + half],
      [lon - half + shift, lat - half],
    ]],
    provenance: { sourceId: 'test', method: 'synthetic', evidence: 'assumed', note: 'test fixture' },
  };
}

/** A full-height band between two east-west metre offsets from the origin. */
function band(id: string, klass: LandUseClass, x0M: number, x1M: number): LandUseArea {
  const [lon, lat] = origin;
  const x0 = x0M * DEGREES_PER_M;
  const x1 = x1M * DEGREES_PER_M;
  const tall = 2000 * DEGREES_PER_M;
  return {
    id,
    class: klass,
    sourceTag: klass,
    rings: [[
      [lon + x0, lat - tall], [lon + x1, lat - tall],
      [lon + x1, lat + tall], [lon + x0, lat + tall], [lon + x0, lat - tall],
    ]],
    provenance: { sourceId: 'test', method: 'synthetic', evidence: 'assumed', note: 'test fixture' },
  };
}

/** A small study at the origin, which is what the disc is centred on. */
const plot: LonLat[] = [
  [origin[0] - 0.0001, origin[1] - 0.0001],
  [origin[0] + 0.0001, origin[1] - 0.0001],
  [origin[0] + 0.0001, origin[1] + 0.0001],
  [origin[0] - 0.0001, origin[1] + 0.0001],
];

describe('readCharacter', () => {
  it('accounts for every sample, so the shares and the unmapped band close at 1', () => {
    const reading = readCharacter(plot, origin, [square('a', 'residential', 150)]);
    const total = reading.shares.reduce((sum, item) => sum + item.share, 0) + reading.unmappedShare;
    expect(total).toBeCloseTo(1, 10);
    expect(reading.samples).toBeGreaterThan(100);
  });

  it('calls a disc of homes residential, and a disc of shops commercial', () => {
    const homes = readCharacter(plot, origin, [square('a', 'residential', 600)]);
    expect(homes.character).toBe('residential');
    expect(homes.residentialShare).toBeGreaterThan(0.99);

    const shops = readCharacter(plot, origin, [square('a', 'commercial', 600)]);
    expect(shops.character).toBe('commercial');
    expect(shops.commercialShare).toBeGreaterThan(0.99);
  });

  it('counts retail as commercial, because the trade split is noisy in OSM', () => {
    const reading = readCharacter(plot, origin, [square('a', 'retail', 600)]);
    expect(reading.character).toBe('commercial');
    expect(reading.commercialShare).toBeGreaterThan(0.99);
    expect(reading.residentialShare).toBe(0);
  });

  /*
   * The failure this guards is the one that makes the panel worthless in
   * Silom: most land carries no landuse tag, so rebasing onto mapped land
   * alone would read a single tagged shop as a wholly commercial district.
   */
  it('refuses a verdict when too little of the disc is mapped', () => {
    const sliver = readCharacter(plot, origin, [square('a', 'commercial', 40)]);
    expect(sliver.unmappedShare).toBeGreaterThan(1 - MIN_MAPPED_SHARE);
    expect(sliver.character).toBe('unmapped');
    // The share itself is still reported; only the headline withholds.
    expect(sliver.commercialShare).toBeGreaterThan(0);
  });

  /*
   * Three bands across the disc, none of them a majority: homes to the west,
   * shops to the east, a civic strip between. A reading that picks a side
   * here would be picking one at every real site too, because a trading
   * street with housing behind it is the ordinary case in this district.
   */
  it('calls a block with no majority mixed rather than picking a side', () => {
    const reading = readCharacter(plot, origin, [
      band('homes', 'residential', -400, -100),
      band('civic', 'civic', -100, 100),
      band('shops', 'commercial', 100, 400),
    ]);
    expect(reading.character).toBe('mixed');
    expect(reading.unmappedShare).toBeCloseTo(0, 2);
    for (const item of reading.shares) expect(item.share).toBeLessThan(0.5);
  });

  it('reports nothing rather than guessing when there is no study', () => {
    const reading = readCharacter([], origin, [square('a', 'residential', 600)]);
    expect(reading.character).toBe('unmapped');
    expect(reading.samples).toBe(0);
  });

  it('ignores mapped land beyond the radius it claims to read', () => {
    const far = readCharacter(plot, origin, [square('a', 'residential', 100, CHARACTER_RADIUS_M * 4)]);
    expect(far.residentialShare).toBe(0);
  });

  /* The shipped site is the only one a reader will see, so its reading is
   * held here too: Silom is a trading district and the panel must say so. */
  it('reads the shipped Silom context as commercial', () => {
    const reading = readCharacter(plot, origin, siteContext.landUse);
    expect(reading.character).toBe('commercial');
    expect(reading.commercialShare).toBeGreaterThan(reading.residentialShare);
  });
});

describe('programFit', () => {
  it('prompts when homes are proposed among shops, and when offices are among homes', () => {
    expect(programFit('condominium', 'commercial')).toContain('mostly commercial');
    expect(programFit('office', 'residential')).toContain('among homes');
  });

  it('confirms a program that matches its surroundings', () => {
    expect(programFit('condominium', 'residential')).toContain('matches the program');
    expect(programFit('office', 'commercial')).toContain('matches the program');
  });

  /*
   * A prompt about neighbours is not a finding. If this ever reads like a
   * verdict a lender will count it as one, which is the whole reason the
   * legal checks live in their own panel.
   */
  it('never speaks as a rule, a breach or a verdict', () => {
    const uses = ['condominium', 'office'] as const;
    const characters = ['residential', 'commercial', 'mixed', 'unmapped'] as const;
    for (const use of uses) {
      for (const character of characters) {
        const text = programFit(use, character);
        if (text === null) continue;
        expect(text).not.toMatch(/fail|breach|violat|prohibit|not permitted|illegal|complian/i);
      }
    }
  });

  it('says nothing at all when the surroundings are unreadable', () => {
    expect(programFit('condominium', 'unmapped')).toBeNull();
    expect(programFit('office', 'unmapped')).toBeNull();
  });
});
