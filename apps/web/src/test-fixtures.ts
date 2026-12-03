import type { ContextBuilding, ContextRoad, LonLat, Provenance, SiteContext } from '@sitelens/domain';

/**
 * A synthetic context on a 10 m grid, so expected areas and distances can be
 * computed by hand. One grid unit is about 10 m at this latitude.
 */
export const TEST_ORIGIN: LonLat = [100.528, 13.7285];
const LON_UNIT = 0.0000925;
const LAT_UNIT = 0.0000904;

/** Grid coordinate to longitude/latitude. One unit is about 10 m. */
export const at = (x: number, y: number): LonLat => [
  TEST_ORIGIN[0] + x * LON_UNIT,
  TEST_ORIGIN[1] + y * LAT_UNIT,
];

const provenance = (note: string): Provenance => ({
  sourceId: 'test-source',
  method: 'osm',
  evidence: 'verified',
  note,
});

export const box = (x0: number, y0: number, x1: number, y1: number): LonLat[] => [
  at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1),
];

export function testBuilding(
  id: string,
  rings: LonLat[][],
  extra: Partial<ContextBuilding> = {},
): ContextBuilding {
  return {
    id,
    rings,
    heightM: 12,
    heightEvidence: 'assumed',
    provenance: provenance(`test building ${id}`),
    ...extra,
  };
}

export function testRoad(
  id: string,
  highway: string,
  line: LonLat[],
  extra: Partial<ContextRoad> = {},
): ContextRoad {
  return {
    id,
    line,
    highway,
    widthM: 12,
    widthEvidence: 'assumed',
    reserveWidthM: null,
    reserveEvidence: 'unknown',
    name: `${highway} ${id}`,
    provenance: provenance(`test road ${id}`),
    ...extra,
  };
}

export function testContext(
  buildings: ContextBuilding[] = [],
  roads: ContextRoad[] = [],
): SiteContext {
  return {
    id: 'test-context',
    name: 'Test',
    district: 'Test district',
    origin: TEST_ORIGIN,
    bbox: [at(-20, -20)[0], at(-20, -20)[1], at(20, 20)[0], at(20, 20)[1]],
    buildings,
    roads,
    landUse: [],
    presets: [],
    sources: [],
    attribution: 'test',
    dataTimestamp: '2026-12-03T00:00:00Z',
  };
}
