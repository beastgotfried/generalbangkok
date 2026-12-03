import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  ContextBuilding,
  ContextRoad,
  LonLat,
  PlotPreset,
  SiteContext,
} from '@sitelens/domain';
import {
  bangRakContext,
  siteContext,
  siteContexts,
} from './context';
/**
 * Silom is the only shipped context. The archived Ari fixture was removed with
 * its 2.1 MB payload; the scope guarantee below is asserted on the registry
 * itself rather than by keeping an out-of-scope dataset to compare against.
 */
const testedContexts = [bangRakContext];

const PRESET_SOURCE_ID = 'sitelens-synthetic-presets';
const OSM_PUBLISHER = 'OpenStreetMap contributors';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SITE_DATA_DIR = resolve(ROOT, 'data/sites');

interface SiteMetadata {
  schemaVersion: number;
  contextId: string;
  site: { slug: string; default: boolean };
  source: {
    id: string;
    provider: string;
    endpoint: string;
    query: string;
    querySha256: string;
    rawSha256: string;
    retrievedAt: string;
    osmTimestamp: string;
    license: string;
    rawCache: string;
  };
  coverage: {
    center: [number, number];
    halfContextM: number;
    bbox: [number, number, number, number];
    featureCoverage: {
      buildings: {
        sourceWays: number;
        withHeightTag: number;
        withLevelsTag: number;
        withHeightOrLevels: number;
        heightOrLevelsPercent: number;
      };
      roads: {
        sourceWays: number;
        namedWays: number;
        namedNonServiceWays: number;
        namedPercent: number;
        namedNonServicePercent: number;
      };
    };
  };
  counts: { buildings: number; buildingHoles: number; roads: number; presets: number };
  fixture: { path: string; sha256: string; bytes: number; canonicalization: string };
  normalization: { targetRoad: { configuredWayId: number } };
  warnings: string[];
}

function loadSiteMetadata(): Map<string, SiteMetadata> {
  const byContextId = new Map<string, SiteMetadata>();
  for (const entry of readdirSync(SITE_DATA_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = resolve(SITE_DATA_DIR, entry.name, 'context-source.json');
    try {
      const metadata = JSON.parse(readFileSync(path, 'utf8')) as SiteMetadata;
      if (typeof metadata.contextId === 'string') byContextId.set(metadata.contextId, metadata);
    } catch {
      // A directory without current metadata is not a fixture source.
    }
  }
  return byContextId;
}

const metadataByContext = loadSiteMetadata();

function metadataFor(context: SiteContext): SiteMetadata {
  const metadata = metadataByContext.get(context.id);
  expect(metadata, `metadata exists for ${context.id}`).toBeDefined();
  if (!metadata) throw new Error(`No metadata for ${context.id}`);
  return metadata;
}

function osmSource(context: SiteContext) {
  const source = context.sources.find(
    (candidate) =>
      candidate.publisher === OSM_PUBLISHER && candidate.license === 'ODbL 1.0',
  );
  expect(source, `${context.id} declares an OSM ODbL source`).toBeDefined();
  if (!source) throw new Error(`No OSM source for ${context.id}`);
  return source;
}

function localMetres([lon, lat]: LonLat, origin: LonLat): [number, number] {
  const latitudeRadians = (origin[1] * Math.PI) / 180;
  return [
    (lon - origin[0]) * 111320 * Math.cos(latitudeRadians),
    (lat - origin[1]) * 110574,
  ];
}

function signedRingAreaM2(ring: LonLat[], origin: LonLat): number {
  const points = ring.map((point) => localMetres(point, origin));
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index]!;
    const next = points[(index + 1) % points.length]!;
    sum += current[0] * next[1] - next[0] * current[1];
  }
  return sum / 2;
}

function ringAreaM2(ring: LonLat[], origin: LonLat): number {
  return Math.abs(signedRingAreaM2(ring, origin));
}

function ringIsOpen(ring: LonLat[]): boolean {
  if (ring.length < 3) return false;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last) return false;
  return first[0] !== last[0] || first[1] !== last[1];
}

function orientation(a: [number, number], b: [number, number], c: [number, number]): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return (
    ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
    ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
  );
}

function ringIsSimple(ring: LonLat[], origin: LonLat): boolean {
  const points = ring.map((point) => localMetres(point, origin));
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]!;
    const b = points[(index + 1) % points.length]!;
    for (let other = index + 1; other < points.length; other += 1) {
      if (Math.abs(index - other) <= 1) continue;
      if (index === 0 && other === points.length - 1) continue;
      const c = points[other]!;
      const d = points[(other + 1) % points.length]!;
      if (segmentsIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

function pointInRing(point: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const current = ring[index]!;
    const prior = ring[previous]!;
    if (
      current[1] > point[1] !== prior[1] > point[1] &&
      point[0] <
        ((prior[0] - current[0]) * (point[1] - current[1])) / (prior[1] - current[1]) + current[0]
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInBbox([lon, lat]: LonLat, bbox: SiteContext['bbox'], epsilon = 1e-9): boolean {
  return (
    lon >= bbox[0] - epsilon &&
    lon <= bbox[2] + epsilon &&
    lat >= bbox[1] - epsilon &&
    lat <= bbox[3] + epsilon
  );
}

function finitePoint([lon, lat]: LonLat): boolean {
  return Number.isFinite(lon) && Number.isFinite(lat) && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90;
}

function compareIds(a: { id: string }, b: { id: string }): number {
  const left = /^(way|relation)\/(\d+)/.exec(a.id);
  const right = /^(way|relation)\/(\d+)/.exec(b.id);
  if (left && right) {
    if (left[1] !== right[1]) return left[1] === 'relation' ? -1 : 1;
    return Number(left[2]) - Number(right[2]);
  }
  return a.id.localeCompare(b.id);
}

function assertRing(ring: LonLat[], label: string, context: SiteContext): void {
  expect(Array.isArray(ring), `${label} is an array`).toBe(true);
  expect(ring.length, `${label} has at least three vertices`).toBeGreaterThanOrEqual(3);
  expect(ringIsOpen(ring), `${label} is open`).toBe(true);
  for (let index = 0; index < ring.length; index += 1) {
    const point = ring[index]!;
    expect(finitePoint(point), `${label} point ${index} is finite`).toBe(true);
    expect(pointInBbox(point, context.bbox), `${label} point ${index} is inside bbox`).toBe(true);
    const next = ring[(index + 1) % ring.length]!;
    expect(
      point[0] !== next[0] || point[1] !== next[1],
      `${label} has no consecutive duplicate`,
    ).toBe(true);
  }
  expect(ringIsSimple(ring, context.origin), `${label} is simple`).toBe(true);
}

function assertRoad(road: ContextRoad, context: SiteContext, osmSourceId: string): void {
  expect(road.id).toMatch(/^way\/\d+/);
  expect(road.line.length).toBeGreaterThanOrEqual(2);
  expect(road.name.length).toBeGreaterThan(0);
  expect(Number.isFinite(road.widthM)).toBe(true);
  expect(road.widthM).toBeGreaterThanOrEqual(2);
  expect(road.widthM).toBeLessThanOrEqual(60);
  expect(['verified', 'assumed', 'unknown']).toContain(road.widthEvidence);
  expect(road.widthEvidence).not.toBe('unknown');
  expect(road.provenance.sourceId).toBe(osmSourceId);
  expect(road.provenance.method).toBe('osm');
  expect(road.provenance.note).toContain('not a surveyed road reserve');
  for (let index = 0; index < road.line.length; index += 1) {
    const point = road.line[index]!;
    expect(finitePoint(point), `${road.id} point ${index} is finite`).toBe(true);
    expect(pointInBbox(point, context.bbox), `${road.id} point ${index} is inside bbox`).toBe(true);
    if (index > 0) {
      const previous = road.line[index - 1]!;
      expect(
        point[0] !== previous[0] || point[1] !== previous[1],
        `${road.id} has no consecutive duplicate`,
      ).toBe(true);
    }
  }
  if (road.widthEvidence === 'verified') {
    expect(road.provenance.note).toContain('OSM width tag');
    expect(road.provenance.note).toContain('not field-surveyed');
  } else {
    expect(road.provenance.note).toContain('estimated');
  }
}

function assertBuilding(
  building: ContextBuilding,
  context: SiteContext,
  osmSourceId: string,
): void {
  expect(building.id).toMatch(/^(way|relation)\/\d+/);
  expect(building.rings.length).toBeGreaterThanOrEqual(1);
  expect(Number.isFinite(building.heightM)).toBe(true);
  expect(building.heightM).toBeGreaterThanOrEqual(2);
  expect(building.heightM).toBeLessThanOrEqual(350);
  expect(['verified', 'assumed', 'unknown']).toContain(building.heightEvidence);
  expect(building.heightEvidence).not.toBe('unknown');
  expect(building.provenance.sourceId).toBe(osmSourceId);
  expect(building.provenance.method).toBe('osm');
  expect(building.provenance.note).toContain('not a cadastral parcel');
  for (let index = 0; index < building.rings.length; index += 1) {
    const ring = building.rings[index]!;
    assertRing(ring, `${building.id} ring ${index}`, context);
    expect(
      ringAreaM2(ring, context.origin),
      `${building.id} ring ${index} has area`,
    ).toBeGreaterThan(1);
    if (index === 0) {
      expect(
        signedRingAreaM2(ring, context.origin),
        `${building.id} outer ring is counter-clockwise`,
      ).toBeGreaterThan(0);
    } else {
      expect(
        signedRingAreaM2(ring, context.origin),
        `${building.id} hole ${index} is clockwise`,
      ).toBeLessThan(0);
    }
    if (index > 0) {
      expect(
        pointInRing(ring[0]!, building.rings[0]!),
        `${building.id} hole ${index} is inside its outer ring`,
      ).toBe(true);
    }
  }
  if (building.heightEvidence === 'verified') {
    expect(building.provenance.note).toContain('OSM height tag');
    expect(building.provenance.note).toContain('not field-surveyed');
  } else {
    expect(building.provenance.note).toContain('estimated');
    expect(building.provenance.note).toMatch(/building:levels|category default/);
  }
}

function roadLineContains(line: LonLat[], point: LonLat): boolean {
  return line.some(
    ([lon, lat]) => Math.abs(lon - point[0]) < 1e-9 && Math.abs(lat - point[1]) < 1e-9,
  );
}

function presetExtents(
  preset: PlotPreset,
  origin: LonLat,
): { along: number; across: number; distances: number[] } {
  const a = localMetres(preset.road.a, origin);
  const b = localMetres(preset.road.b, origin);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / length;
  const uy = (b[1] - a[1]) / length;
  const alongValues: number[] = [];
  const acrossValues: number[] = [];
  const distances: number[] = [];
  for (const point of preset.ring) {
    const local = localMetres(point, origin);
    const dx = local[0] - a[0];
    const dy = local[1] - a[1];
    alongValues.push(dx * ux + dy * uy);
    acrossValues.push(-dx * uy + dy * ux);
    distances.push(ux * dy - uy * dx);
  }
  return {
    along: Math.max(...alongValues) - Math.min(...alongValues),
    across: Math.max(...acrossValues) - Math.min(...acrossValues),
    distances,
  };
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, canonicalize((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

function stripFixtureChecksum(note: string): string {
  return note.replace(/ Fixture SHA-256 [0-9a-f]{64}\./g, '');
}

function fixtureHash(context: SiteContext): string {
  const copy = JSON.parse(JSON.stringify(context)) as SiteContext;
  for (const source of copy.sources) {
    if (typeof source.note === 'string') source.note = stripFixtureChecksum(source.note);
  }
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(copy)), 'utf8')
    .digest('hex');
}

describe('SiteLens real contexts', () => {
  it('ships Silom and nothing else', () => {
    expect(siteContexts).toHaveLength(1);
    expect(siteContexts[0]!.id).toBe(bangRakContext.id);
    expect(siteContext.id).toBe(siteContexts[0]!.id);
    expect(fixtureHash(siteContext)).toBe(fixtureHash(bangRakContext));
    expect(siteContext).toBe(bangRakContext);
    expect(siteContexts.every((context) => context.buildings.length > 0)).toBe(true);
  });

  it('keeps every shipped context inside the Silom study area', () => {
    for (const context of siteContexts) {
      expect(context.district).toContain('Bang Rak');
      expect(context.bbox[0]).toBeGreaterThan(100.5);
      expect(context.bbox[2]).toBeLessThan(100.54);
    }
  });

  for (const context of testedContexts) {
    describe(`${context.name} context`, () => {
      const metadata = metadataFor(context);
      const source = osmSource(context);
      const [west, south, east, north] = context.bbox;

      it('declares an attributable, timestamped ODbL source, boundary, and traceable fixture', () => {
        expect(context.id).toBe(metadata.contextId);
        expect(context.name.length).toBeGreaterThan(0);
        expect(context.district).toContain('Bangkok');
        expect(Number.isFinite(Date.parse(context.dataTimestamp))).toBe(true);
        expect(west).toBeLessThan(east);
        expect(south).toBeLessThan(north);
        expect(context.origin[0]).toBeGreaterThanOrEqual(west);
        expect(context.origin[0]).toBeLessThanOrEqual(east);
        expect(context.origin[1]).toBeGreaterThanOrEqual(south);
        expect(context.origin[1]).toBeLessThanOrEqual(north);

        const widthM = (east - west) * 111320 * Math.cos((context.origin[1] * Math.PI) / 180);
        const heightM = (north - south) * 110574;
        expect(widthM).toBeGreaterThan(800);
        expect(widthM).toBeLessThan(1600);
        expect(heightM).toBeGreaterThan(800);
        expect(heightM).toBeLessThan(1600);

        expect(source.id).toBe(metadata.source.id);
        expect(source.publisher).toBe(OSM_PUBLISHER);
        expect(source.license).toBe('ODbL 1.0');
        expect(source.url).toMatch(/^https:\/\//);
        expect(Number.isFinite(Date.parse(source.retrievedAt ?? ''))).toBe(true);
        expect(Date.parse(context.dataTimestamp)).toBeLessThanOrEqual(
          Date.parse(source.retrievedAt ?? '') + 1000,
        );
        expect(context.dataTimestamp).toBe(metadata.source.osmTimestamp);
        expect(source.note).toMatch(/Fixture SHA-256 [0-9a-f]{64}/);
        expect(source.note).toContain('ODbL');

        expect(metadata.source.provider).toBe('OpenStreetMap');
        expect(metadata.source.endpoint).toMatch(/^https:\/\//);
        expect(metadata.source.querySha256).toMatch(/^[0-9a-f]{64}$/);
        expect(metadata.source.rawSha256).toMatch(/^[0-9a-f]{64}$/);
        expect(metadata.source.query).toContain(
          `${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)}`,
        );
        expect(metadata.source.rawCache).toContain('git-ignored');
        expect(metadata.coverage.bbox).toEqual([...context.bbox]);
        expect(metadata.fixture.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(metadata.fixture.bytes).toBeGreaterThan(0);
        expect(metadata.fixture.sha256).toBe(fixtureHash(context));

        expect(context.sources.some((candidate) => candidate.id === 'odbl-1.0')).toBe(true);
        expect(context.attribution).toContain('OpenStreetMap');
        expect(context.attribution).toContain('ODbL');
        expect(context.attribution).toContain('not cadastral parcels');
      });

      it('contains dense buildings, usable roads, unique IDs, and deterministic order', () => {
        expect(context.buildings.length).toBeGreaterThanOrEqual(100);
        expect(context.roads.length).toBeGreaterThanOrEqual(10);
        expect(context.presets.length).toBe(3);
        expect(metadata.counts.buildings).toBe(context.buildings.length);
        expect(metadata.counts.roads).toBe(context.roads.length);
        expect(metadata.counts.presets).toBe(context.presets.length);

        const ids = [
          ...context.buildings.map((building) => building.id),
          ...context.roads.map((road) => road.id),
          ...context.presets.map((preset) => preset.id),
        ];
        expect(new Set(ids).size).toBe(ids.length);
        expect(
          context.buildings.every((building) => /^(way|relation)\/\d+/.test(building.id)),
        ).toBe(true);
        expect(context.roads.every((road) => /^way\/\d+/.test(road.id))).toBe(true);

        const sortedBuildings = [...context.buildings].sort(compareIds);
        const sortedRoads = [...context.roads].sort(compareIds);
        expect(context.buildings.map((building) => building.id)).toEqual(
          sortedBuildings.map((building) => building.id),
        );
        expect(context.roads.map((road) => road.id)).toEqual(
          sortedRoads.map((road) => road.id),
        );

        const sourceIds = new Set(context.sources.map((entry) => entry.id));
        for (const record of [...context.buildings, ...context.roads, ...context.presets]) {
          expect(sourceIds.has(record.provenance.sourceId)).toBe(true);
        }
      });

      it('keeps every footprint and road closed-policy compliant, finite, and inside the bbox', () => {
        for (const building of context.buildings) assertBuilding(building, context, source.id);
        for (const road of context.roads) assertRoad(road, context, source.id);
        expect(
          context.buildings
            .filter((building) => building.rings.length > 1)
            .every((building) => building.id.startsWith('relation/')),
        ).toBe(true);
      });

      it('states estimated heights and widths without claiming a survey', () => {
        const verifiedHeights = context.buildings.filter(
          (building) => building.heightEvidence === 'verified',
        );
        const assumedHeights = context.buildings.filter(
          (building) => building.heightEvidence === 'assumed',
        );
        expect(verifiedHeights.length).toBeGreaterThan(0);
        expect(assumedHeights.length).toBeGreaterThan(0);
        expect(
          assumedHeights.every((building) => building.provenance.note.includes('estimated')),
        ).toBe(true);
        expect(
          verifiedHeights.every((building) =>
            building.provenance.note.includes('not field-surveyed'),
          ),
        ).toBe(true);

        const assumedWidths = context.roads.filter((road) => road.widthEvidence === 'assumed');
        expect(assumedWidths.length).toBeGreaterThan(0);
        expect(
          assumedWidths.every((road) => road.provenance.note.includes('estimated')),
        ).toBe(true);

        const namedRoads = context.roads.filter((road) => !road.name.startsWith('Unnamed '));
        const unnamedRoads = context.roads.filter((road) => road.name.startsWith('Unnamed '));
        expect(namedRoads.length).toBeGreaterThan(0);
        expect(unnamedRoads.length).toBeGreaterThan(0);
        expect(
          unnamedRoads.every((road) =>
            road.provenance.note.includes('display name generated'),
          ),
        ).toBe(true);

        const coverage = metadata.coverage.featureCoverage;
        expect(coverage.buildings.withHeightOrLevels).toBe(
          coverage.buildings.withHeightTag + coverage.buildings.withLevelsTag,
        );
        expect(coverage.buildings.withHeightOrLevels).toBeGreaterThan(0);
        expect(coverage.buildings.heightOrLevelsPercent).toBeGreaterThan(0);
        expect(coverage.buildings.heightOrLevelsPercent).toBeLessThanOrEqual(100);
        expect(coverage.roads.namedWays).toBeGreaterThan(0);
        expect(coverage.roads.namedNonServiceWays).toBeGreaterThan(0);
        expect(coverage.roads.namedPercent).toBeLessThanOrEqual(100);
      });

      it('provides three synthetic, one-sided plot presets on one actual OSM road', () => {
        const expectedNames = ['Study boundary', 'Courtyard study', 'Compact site'];
        expect(context.presets.map((preset) => preset.name)).toEqual(expectedNames);
        expect(new Set(context.presets.map((preset) => preset.id)).size).toBe(3);

        for (const preset of context.presets) {
          expect(preset.provenance.sourceId).toBe(PRESET_SOURCE_ID);
          expect(preset.provenance.method).toBe('synthetic');
          expect(preset.provenance.evidence).toBe('assumed');
          expect(preset.provenance.note.toLowerCase()).toContain('not a cadastral parcel');
          expect(preset.provenance.note.toLowerCase()).toContain('not a zoning determination');
          expect(preset.provenance.note.toLowerCase()).toContain('hypothetical redevelopment');
          expect(preset.provenance.note).toMatch(
            /overlaps \d+ mapped OSM building footprint|does not overlap any mapped OSM building footprint/,
          );
          expect(preset.road.name.length).toBeGreaterThan(0);
          expect(Number.isFinite(preset.road.widthM)).toBe(true);
          expect(preset.road.widthM).toBeGreaterThanOrEqual(2);
          expect(preset.road.widthM).toBeLessThanOrEqual(60);
          expect(preset.road.evidence).not.toBe('unknown');
          expect(pointInBbox(preset.road.a, context.bbox)).toBe(true);
          expect(pointInBbox(preset.road.b, context.bbox)).toBe(true);
          expect(preset.road.a).not.toEqual(preset.road.b);

          assertRing(preset.ring, `${preset.id} ring`, context);
          expect(signedRingAreaM2(preset.ring, context.origin)).toBeGreaterThan(0);
          expect(ringAreaM2(preset.ring, context.origin)).toBeGreaterThan(400);
          expect(ringAreaM2(preset.ring, context.origin)).toBeLessThan(10000);

          const extents = presetExtents(preset, context.origin);
          expect(extents.along).toBeGreaterThanOrEqual(30);
          expect(extents.along).toBeLessThanOrEqual(80);
          expect(extents.across).toBeGreaterThanOrEqual(30);
          expect(extents.across).toBeLessThanOrEqual(80);

          const signs = new Set(extents.distances.map((distance) => Math.sign(distance)));
          expect(signs.size).toBe(1);
          const nearest = Math.min(...extents.distances.map((distance) => Math.abs(distance)));
          expect(nearest).toBeGreaterThan(preset.road.widthM / 2);

          const roadLine = context.roads.find(
            (road) =>
              roadLineContains(road.line, preset.road.a) &&
              roadLineContains(road.line, preset.road.b),
          );
          expect(roadLine, `${preset.id} facing road includes both road points`).toBeDefined();
          expect(roadLine?.name).toBe(preset.road.name);
          expect(roadLine?.widthM).toBe(preset.road.widthM);
          expect(roadLine?.widthEvidence).toBe(preset.road.evidence);
          expect(roadLine?.id).toMatch(
            new RegExp(`^way/${metadata.normalization.targetRoad.configuredWayId}(/\\d+)?$`),
          );
        }

        const names = new Set(context.presets.map((preset) => preset.road.name));
        expect(names.size).toBe(1);
        expect([...names][0]!.startsWith('Unnamed ')).toBe(false);

        const courtyard = context.presets.find((preset) => preset.id === 'courtyard-study');
        expect(courtyard).toBeDefined();
        if (courtyard) {
          const area = ringAreaM2(courtyard.ring, context.origin);
          const extents = presetExtents(courtyard, context.origin);
          expect(area).toBeLessThan(extents.along * extents.across - 100);
        }
      });
    });
  }

  /**
   * The Silom extract contains no multipolygon building with a hole, so the
   * hole path through ingestion and rendering is exercised only by synthetic
   * fixtures. The metadata must still agree with the fixture exactly, which is
   * what this asserts; a non-zero count would mean real holes appeared and the
   * renderer's hole handling started carrying shipped data.
   */
  it('uses a unique OSM dataset source ID and agrees with its recorded hole count', () => {
    const osmSourceIds = testedContexts.map((context) => osmSource(context).id);
    expect(new Set(osmSourceIds).size).toBe(testedContexts.length);
    for (const context of testedContexts) {
      expect(metadataFor(context).counts.buildingHoles).toBe(
        context.buildings.reduce(
          (sum, building) => sum + building.rings.length - 1,
          0,
        ),
      );
    }
  });
});
