import { describe, expect, it } from 'vitest';
import type { LonLat } from '@sitelens/domain';
import railFixtureJson from './constraints-rail.json';
import {
  DEEP_FOUNDATION_STOREYS,
  foundationPlausibilityNote,
  physicalConstraints,
  railDistanceMetres,
  type LocalPoint,
  type RailFixture,
} from './constraints';

const IDENTITY_ORIGIN: LonLat = [0, 0];
/**
 * A deterministic projector for the synthetic tests: degrees straight to
 * metres at a flat 100 m per 0.001 degree. The real panel projects with
 * EPSG:32647; the tests only need a faithful, checkable scale.
 */
const toLocal = (lonLat: LonLat, _origin: LonLat): LocalPoint => ({
  x: lonLat[0] * 100_000,
  y: lonLat[1] * 100_000,
});

const input = {
  plot: [
    [0.001, 0.001],
    [0.002, 0.001],
    [0.002, 0.002],
    [0.001, 0.002],
  ] as LonLat[],
  origin: IDENTITY_ORIGIN,
  toLocal,
};

const emptyFixture: RailFixture = {
  schemaVersion: 1,
  site: { slug: 'test', id: 'test', name: 'Test', district: 'Test' },
  origin: IDENTITY_ORIGIN,
  bbox: [0, 0, 0.01, 0.01] as const,
  stationPadM: 600,
  lines: [],
  shafts: [],
  stations: [],
  sources: [],
  attribution: '',
  dataTimestamp: '2026-01-01T00:00:00Z',
};

const realFixture = railFixtureJson as unknown as RailFixture;

describe('rail fixture', () => {
  it('is a valid snapshot with stations and clipped lines', () => {
    expect(realFixture.schemaVersion).toBe(1);
    expect(realFixture.lines.length).toBeGreaterThan(0);
    const [west, south, east, north] = realFixture.bbox;
    for (const line of realFixture.lines) {
      expect(line.id).toMatch(/^way\/\d+(\/\d+)?$/);
      expect(line.lengthM).toBeGreaterThan(0);
      for (const [lon, lat] of line.line) {
        expect(lon).toBeGreaterThanOrEqual(west);
        expect(lon).toBeLessThanOrEqual(east);
        expect(lat).toBeGreaterThanOrEqual(south);
        expect(lat).toBeLessThanOrEqual(north);
      }
    }
  });

  it('keeps the inside flag and the distance consistent for every station', () => {
    expect(realFixture.stations.length).toBeGreaterThan(0);
    for (const station of realFixture.stations) {
      expect(station.name, station.id).toBeTruthy();
      if (station.insideBbox) expect(station.distanceToBboxM).toBe(0);
      else expect(station.distanceToBboxM).toBeGreaterThan(0);
    }
  });

  it('records at least one station inside and one outside the bbox', () => {
    expect(realFixture.stations.some((station) => station.insideBbox)).toBe(true);
    expect(realFixture.stations.some((station) => !station.insideBbox)).toBe(true);
  });
});

describe('physicalConstraints evidence discipline', () => {
  const constraints = physicalConstraints(input);

  it('gives every constraint a name, statement, consequence and support', () => {
    expect(constraints.length).toBeGreaterThanOrEqual(8);
    for (const constraint of constraints) {
      expect(constraint.name).toBeTruthy();
      expect(constraint.statement.length).toBeGreaterThan(40);
      expect(constraint.consequence.length).toBeGreaterThan(40);
      expect(constraint.support.length).toBeGreaterThan(0);
    }
  });

  it('uses unique ids so the panel keys and data hooks stay stable', () => {
    const ids = constraints.map((constraint) => constraint.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('requires a cited source for verified entries', () => {
    for (const constraint of constraints.filter((item) => item.status === 'verified')) {
      expect(
        constraint.support.some((support) => support.kind === 'source'),
        constraint.id,
      ).toBe(true);
    }
  });

  it('requires a cited basis for assumed entries', () => {
    for (const constraint of constraints.filter((item) => item.status === 'assumed')) {
      expect(
        constraint.support.some((support) => support.kind === 'source'),
        constraint.id,
      ).toBe(true);
    }
  });

  it('names the required enquiry for unknown entries', () => {
    for (const constraint of constraints.filter((item) => item.status === 'unknown')) {
      expect(
        constraint.support.some((support) => support.kind === 'enquiry'),
        constraint.id,
      ).toBe(true);
    }
  });

  it('leads with the MRT zone as an assumption and states the unpublished width', () => {
    const zone = constraints.find((constraint) => constraint.id === 'mrt-building-restriction-zone');
    expect(zone?.status).toBe('assumed');
    expect(zone?.statement).toContain('not confirmed');
    // Not the volume number: that pairing could not be confirmed, and an
    // unverifiable citation in a product built on traceable citation is
    // worse than no citation at all.
    expect(zone?.statement).toContain('MRTA Act B.E. 2543');
    expect(zone?.statement).not.toContain('vol. 141');
    expect(zone?.consequence).toContain('1:50,000');
    expect(zone?.consequence).toContain('no corridor width is published at usable resolution');
    expect(zone?.support.some((support) => support.kind === 'enquiry')).toBe(true);
    expect(zone?.support.find((support) => support.kind === 'source')?.title).toContain('UNVERIFIED');
  });

  it('never derives the corridor from the measured distance', () => {
    const distance = constraints.find((constraint) => constraint.id === 'mrt-centreline-distance');
    expect(distance?.status).toBe('verified');
    expect(distance?.statement).toMatch(/about [\d,]+ m from the mapped MRT Blue Line centreline/);
    expect(distance?.statement).toContain('EPSG:32647 local metres');
    expect(distance?.consequence).not.toContain('inside the zone');
    expect(distance?.consequence).toContain('not compliance');
  });

  it('marks the buried services unknown and names each utility enquiry', () => {
    const utilities = constraints.find((constraint) => constraint.id === 'buried-utilities');
    expect(utilities?.status).toBe('unknown');
    expect(utilities?.statement).toContain('refuses to guess');
    const enquiries = utilities?.support ?? [];
    expect(enquiries.filter((support) => support.kind === 'enquiry').length).toBeGreaterThanOrEqual(5);
    const titles = enquiries.map((support) => support.title).join(' | ');
    expect(titles).toContain('Metropolitan Electricity Authority');
    expect(titles).toContain('Metropolitan Waterworks Authority');
    expect(titles).toContain('Telecom');
    const wrapper = enquiries.find((support) => support.id === 'bma-unified-utility-enquiry');
    expect(wrapper?.url).toBe('https://bma-utility.bangkok.go.th/');
  });

  it('keeps the subsoil entry an assumption with its published basis', () => {
    const subsoil = constraints.find((constraint) => constraint.id === 'subsoil-profile');
    expect(subsoil?.status).toBe('assumed');
    expect(subsoil?.statement).toContain('soft to medium-stiff clays to about 14 m');
    expect(subsoil?.statement).toContain('first dense sand at about 26-37 m');
    expect(subsoil?.consequence).toContain('not a reading of this plot');
  });

  /*
   * The flat ground was the one assumption the model made silently. A reader
   * saw a flat site in both views with nothing to say whether that was
   * measured or assumed, which is exactly the gap every other entry here
   * exists to close.
   */
  it('declares the flat ground an assumption rather than leaving it unsaid', () => {
    const ground = constraints.find((constraint) => constraint.id === 'ground-elevation');
    expect(ground?.status).toBe('assumed');
    expect(ground?.statement).toContain('one flat plane');
    expect(ground?.statement).toContain('No terrain model');
    // Storey elevations are measured from an assumed zero, so the panel must
    // not let them read as levels against a datum.
    expect(ground?.consequence).toContain('relative');
    expect(ground?.consequence).toContain('not from a datum');
    // An assumption with no way to replace it is a dead end, so the entry
    // names the survey that supersedes it.
    const survey = ground?.support.find((support) => support.id === 'topographic-survey');
    expect(survey?.kind).toBe('enquiry');
  });

  it('reports the stations from the fixture with their inside-outside positions', () => {
    const stations = constraints.find((constraint) => constraint.id === 'rail-stations');
    expect(stations?.status).toBe('verified');
    for (const station of realFixture.stations) {
      expect(stations?.statement).toContain(station.name);
    }
    expect(stations?.statement).toContain('inside the study bbox');
    expect(stations?.statement).toContain('outside the study bbox');
  });

  it('marks the alignment entries verified and refuses BTS/MRT symmetry', () => {
    const mrt = constraints.find((constraint) => constraint.id === 'rail-alignment-mrt-blue-line');
    const bts = constraints.find((constraint) => constraint.id === 'rail-alignment-bts-silom-line');
    expect(mrt?.status).toBe('verified');
    expect(mrt?.statement).toContain('MRT Blue Line');
    expect(mrt?.statement).toContain('tunnel');
    expect(bts?.status).toBe('verified');
    expect(bts?.consequence).toContain('this entry makes no zone claim');
  });
});

describe('physicalConstraints with an empty snapshot', () => {
  const constraints = physicalConstraints({ ...input, fixture: emptyFixture });

  it('turns rail alignments, stations and the distance into named enquiries', () => {
    for (const id of ['rail-alignments', 'rail-stations', 'mrt-centreline-distance']) {
      const entry = constraints.find((constraint) => constraint.id === id);
      expect(entry?.status, id).toBe('unknown');
      expect(entry?.support.some((support) => support.kind === 'enquiry'), id).toBe(true);
    }
    expect(constraints.find((constraint) => constraint.id === 'mrt-centreline-distance')?.statement).toContain('No mapped MRT centreline');
  });

  it('keeps the non-rail constraints intact when the snapshot is empty', () => {
    expect(constraints.find((constraint) => constraint.id === 'mrt-building-restriction-zone')).toBeTruthy();
    expect(constraints.find((constraint) => constraint.id === 'buried-utilities')?.status).toBe('unknown');
  });
});

describe('railDistanceMetres', () => {
  it('measures a perpendicular distance and handles crossing segments', () => {
    const plot: LocalPoint[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const rail: LocalPoint[][] = [
      [
        { x: 0, y: 15 },
        { x: 10, y: 15 },
      ],
    ];
    expect(railDistanceMetres(plot, rail)).toBeCloseTo(5, 6);

    const crossingRail: LocalPoint[][] = [
      [
        { x: 5, y: -5 },
        { x: 5, y: 20 },
      ],
    ];
    expect(railDistanceMetres(plot, crossingRail)).toBe(0);
  });

  it('returns null when no line exists to measure against', () => {
    expect(railDistanceMetres([{ x: 0, y: 0 }, { x: 1, y: 0 }], [])).toBeNull();
  });
});

describe('foundationPlausibilityNote', () => {
  it('keeps the default 7 storeys on the cautious low note', () => {
    const note = foundationPlausibilityNote(7, 3.2);
    expect(note.statement).toContain('7-storey request');
    expect(note.statement).toContain('soft marine clay still runs about 14 m thick');
    expect(note.statement).toContain('first dense sand');
    expect(note.statement).not.toContain('Piles must reach');
    expect(note.consequence).toContain('not a measurement of this plot');
    expect(note.consequence).toContain('not a geotechnical clearance');
  });

  it('moves to deep foundations at the threshold', () => {
    expect(foundationPlausibilityNote(DEEP_FOUNDATION_STOREYS - 1, 3.2).statement).not.toContain('Piles must reach');
    expect(foundationPlausibilityNote(DEEP_FOUNDATION_STOREYS, 3.2).statement).toContain('Piles must reach');
  });

  it('demands piles into the sand for a 100-storey request, within the same assumption', () => {
    const note = foundationPlausibilityNote(100, 3.2);
    expect(note.statement).toContain('100-storey request');
    expect(note.statement).toContain('soft marine clay about 14 m');
    expect(note.statement).toContain('Piles must reach a dense sand stratum');
    expect(note.status).toBe('assumed');
    expect(note.consequence).toContain('not a measurement of this plot');
    expect(note.consequence).toContain('not a geotechnical clearance');
    expect(note.support.some((support) => support.kind === 'source')).toBe(true);
  });
});
