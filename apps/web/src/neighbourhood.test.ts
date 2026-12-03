import { describe, expect, it } from 'vitest';
import { siteContext, silomAmenities, type AmenityPoint } from '@sitelens/data';
import { project } from '@sitelens/engine';
import { at, TEST_ORIGIN } from './test-fixtures';
import {
  CATEGORY_ORDER, CATEGORY_LABEL, EMPTY_STATE_TEXT, METRES_PER_MINUTE,
  neighbourhoodRows, studyMidpoint, walkMinutesLabel,
} from './Neighbourhood';

const point = (
  id: string,
  category: AmenityPoint['category'],
  x: number,
  y: number,
  name = `place ${id}`,
): AmenityPoint => ({
  id,
  category,
  name,
  generated: false,
  kind: null,
  sourceTag: 'test=point',
  lonLat: at(x, y),
});

describe('studyMidpoint', () => {
  it('is the mean of the projected vertices, not a centre of the bounding box', () => {
    const plot = [at(0, 0), at(4, 0), at(4, 2), at(0, 2)];
    const midpoint = studyMidpoint(plot, TEST_ORIGIN);
    const expected = project(at(2, 1), TEST_ORIGIN);
    expect(midpoint).not.toBeNull();
    // Transverse Mercator is exactly the reason metres are computed at all:
    // the projected mean differs from projecting the degree mean by microns.
    expect(Math.abs(midpoint!.x - expected.x)).toBeLessThan(1e-3);
    expect(Math.abs(midpoint!.y - expected.y)).toBeLessThan(1e-3);
  });

  it('returns null for an empty plot instead of dividing by zero', () => {
    expect(studyMidpoint([], TEST_ORIGIN)).toBeNull();
  });
});

describe('neighbourhoodRows', () => {
  it('keeps the home-buyer order, transit first and worship last', () => {
    const rows = neighbourhoodRows([at(0, 0), at(1, 0), at(1, 1)], TEST_ORIGIN, []);
    expect(rows.map(row => row.category)).toEqual([...CATEGORY_ORDER]);
    expect(rows[0]!.category).toBe('transit');
    expect(rows.at(-1)!.category).toBe('worship');
  });

  it('measures a straight line from the midpoint to the mapped point', () => {
    const plot = [at(-1, -1), at(1, -1), at(1, 1)];
    // The midpoint is the mean of the vertices, not at()(0, 0), so the
    // expected distance is computed from the same mean here.
    const midpoint = studyMidpoint(plot, TEST_ORIGIN)!;
    const target = point('n/1', 'transit', 5, 0);
    const expected = Math.hypot(
      project(target.lonLat, TEST_ORIGIN).x - midpoint.x,
      project(target.lonLat, TEST_ORIGIN).y - midpoint.y,
    );
    const row = neighbourhoodRows(plot, TEST_ORIGIN, [target])[0]!;
    expect(row.nearest?.id).toBe('n/1');
    expect(row.distanceM).not.toBeNull();
    expect(row.distanceM).toBeCloseTo(expected, 0);
  });

  it('returns one row per category and never omits an empty one', () => {
    const rows = neighbourhoodRows([at(0, 0), at(1, 0), at(1, 1)], TEST_ORIGIN, [
      point('n/1', 'school', 2, 0),
    ]);
    expect(rows).toHaveLength(CATEGORY_ORDER.length);
    expect(rows.every(row => row.category in CATEGORY_LABEL)).toBe(true);
    const empty = rows.filter(row => row.nearest === null);
    // Eight categories have no points at all, yet all eight are present.
    expect(empty).toHaveLength(CATEGORY_ORDER.length - 1);
    expect(EMPTY_STATE_TEXT).toBe('None within the mapped area');
  });

  it('recomputes when the plot moves, without touching the layer', () => {
    const points = [point('n/1', 'transit', 0, 0)];
    const nearPlot = [at(0, 0), at(1, 0), at(1, 1)];
    const farPlot = [at(-15, -15), at(-14, -15), at(-14, -14)];
    const nearDistance = neighbourhoodRows(nearPlot, TEST_ORIGIN, points)[0]!.distanceM;
    const farDistance = neighbourhoodRows(farPlot, TEST_ORIGIN, points)[0]!.distanceM;
    expect(nearDistance).not.toBeNull();
    expect(farDistance).not.toBeNull();
    expect(farDistance!).toBeGreaterThan(nearDistance! + 100);
  });
});

describe('walkMinutesLabel', () => {
  it('states the pace in whole minutes', () => {
    // 400 m at 80 m per minute is exactly five minutes.
    expect(walkMinutesLabel(METRES_PER_MINUTE * 5)).toBe('about 5 min on foot');
    expect(walkMinutesLabel(121)).toBe('about 2 min on foot');
  });

  it('never rounds a positive distance down to zero minutes', () => {
    expect(walkMinutesLabel(29)).toBe('under a minute');
    expect(walkMinutesLabel(0)).toBe('under a minute');
  });
});

describe('silomAmenities fixture', () => {
  it('carries the ODbL attribution and covers only the declared bbox', () => {
    expect(silomAmenities.attribution).toContain('© OpenStreetMap contributors');
    expect(silomAmenities.sources.some(source => source.license === 'ODbL 1.0')).toBe(true);
    const ids = new Set<string>();
    for (const amenity of silomAmenities.points) {
      expect(ids.has(amenity.id), `duplicate id ${amenity.id}`).toBe(false);
      ids.add(amenity.id);
      const [west, south, east, north] = silomAmenities.bbox;
      const [lon, lat] = amenity.lonLat;
      expect(lon).toBeGreaterThanOrEqual(west);
      expect(lon).toBeLessThanOrEqual(east);
      expect(lat).toBeGreaterThanOrEqual(south);
      expect(lat).toBeLessThanOrEqual(north);
      expect(amenity.name.length).toBeGreaterThan(0);
    }
  });

  it('shows the empty state for a category with nothing mapped', () => {
    /*
     * Asserted against an empty input rather than against whichever category
     * happens to be unmapped. The original version used universities, which
     * were absent only because the search bbox was too narrow; widening it to
     * find the real nearest station populated them and broke a test that was
     * never about universities.
     */
    const rows = neighbourhoodRows(
      siteContext.presets[0]!.ring,
      siteContext.origin,
      [],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.nearest, row.category).toBeNull();
      expect(row.distanceM, row.category).toBeNull();
    }
  });

  it('finds the station a reader on Silom Road would actually walk to', () => {
    // The search area used to stop short of Silom Road's own BTS stations, so
    // the panel named Sam Yan 660 m away while Chong Nonsi sat at 283 m.
    const rows = neighbourhoodRows(
      siteContext.presets[0]!.ring,
      siteContext.origin,
      silomAmenities.points,
    );
    const transit = rows.find(row => row.category === 'transit');
    expect(transit?.nearest).not.toBeNull();
    expect(transit!.distanceM!).toBeLessThan(400);
  });
});
