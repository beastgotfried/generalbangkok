import { describe, expect, it } from 'vitest';
import { at, box, testBuilding, testContext } from './test-fixtures';
import { buildingAt, pickPlotAt, plotFromUserRing, ringAreaM2 } from './plot-input';

const block = testBuilding('way/block', [box(-1, -1, 11, 11)]);
const small = testBuilding('way/small', [box(2, 2, 4, 4)], { name: 'Shophouse' });
const donut = testBuilding('way/donut', [box(6, 6, 10, 10), box(7, 7, 9, 9)]);
const context = testContext([block, small, donut]);

describe('ringAreaM2', () => {
  it('measures a 20 m square in square metres', () => {
    expect(ringAreaM2(box(0, 0, 2, 2), context.origin)).toBeGreaterThan(395);
    expect(ringAreaM2(box(0, 0, 2, 2), context.origin)).toBeLessThan(405);
  });

  it('is independent of winding direction', () => {
    const ring = box(0, 0, 2, 2);
    expect(ringAreaM2([...ring].reverse(), context.origin)).toBeCloseTo(
      ringAreaM2(ring, context.origin),
      6,
    );
  });

  it('treats a degenerate ring as no area rather than throwing', () => {
    expect(ringAreaM2([at(0, 0), at(1, 1)], context.origin)).toBe(0);
  });
});

describe('buildingAt', () => {
  it('prefers the smallest footprint containing the point', () => {
    expect(buildingAt(context, at(3, 3))?.id).toBe('way/small');
  });

  it('does not match a point inside a footprint hole', () => {
    // (8,8) sits in the donut's hole, so the enclosing block is the only match.
    expect(buildingAt(context, at(8, 8))?.id).toBe('way/block');
  });

  it('matches the donut itself between its outer ring and its hole', () => {
    expect(buildingAt(context, at(6.5, 6.5))?.id).toBe('way/donut');
  });

  it('returns null where nothing is mapped', () => {
    expect(buildingAt(context, at(18, 18))).toBeNull();
  });
});

describe('pickPlotAt', () => {
  it('derives a boundary from a mapped footprint and keeps the parcel assumed', () => {
    const candidate = pickPlotAt(context, at(3, 3));
    expect(candidate?.origin).toEqual({
      kind: 'building-footprint',
      buildingId: 'way/small',
      buildingName: 'Shophouse',
    });
    expect(candidate?.label).toBe('Shophouse');
    expect(candidate?.evidence).toBe('assumed');
    expect(candidate?.provenance.method).toBe('osm');
    expect(candidate?.provenance.note).toContain('not a cadastral parcel');
    expect(candidate?.areaM2).toBeGreaterThan(395);
    expect(candidate?.areaM2).toBeLessThan(405);
  });

  it('records that a footprint with holes contributes only its outer ring', () => {
    const candidate = pickPlotAt(context, at(6.5, 6.5));
    expect(candidate?.ring.length).toBe(4);
    expect(candidate?.provenance.note).toContain('1 hole(s)');
  });

  it('returns null rather than inventing a boundary', () => {
    expect(pickPlotAt(context, at(18, 18))).toBeNull();
  });
});

describe('plotFromUserRing', () => {
  it('labels a drawn boundary as user input and not as mapped data', () => {
    const candidate = plotFromUserRing(context, box(0, 0, 2, 2));
    expect(candidate.origin).toEqual({ kind: 'drawn' });
    expect(candidate.evidence).toBe('assumed');
    expect(candidate.provenance.method).toBe('user-drawn');
    expect(candidate.provenance.sourceId).toBe('sitelens-user-input');
  });

  it('distinguishes typed coordinates from a drawn boundary', () => {
    const candidate = plotFromUserRing(context, box(0, 0, 2, 2), 'coordinates');
    expect(candidate.origin).toEqual({ kind: 'coordinates' });
    expect(candidate.label).toBe('Entered boundary');
  });
});
