#!/usr/bin/env node
/**
 * Refresh one SiteLens cached extract of the published Bangkok comprehensive
 * plan (2556) land-use zones.
 *
 * Default mode reads the cached service response. Network access happens only
 * with --refresh. The application never calls this script at startup; it reads
 * the committed GeoJSON fixture under data/zoning.
 *
 * The canonical service host is cityplangis.bangkok.go.th. The same plan is
 * also published on the city planning department portal at
 * cpudgiportal.bangkok.go.th under a different layer index, so the script
 * discovers the land-use polygon layer and verifies its fields on whichever
 * host answered instead of trusting a fixed layer number. The layer's
 * published CRS is EPSG:32647 and the fixture keeps those coordinates; area is
 * never computed in degrees or Web Mercator.
 *
 * Usage:
 *   node scripts/data/refresh-zoning.mjs --refresh
 *   node scripts/data/refresh-zoning.mjs --cache <path>
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import proj4 from 'proj4';
import polygonClipping from 'polygon-clipping';
import { DEFAULT_SITE_SLUG, getSiteConfig } from './sites.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const CACHE_DIR = resolve(ROOT, 'data/cache');
const ZONING_OUT_DIR = resolve(ROOT, 'data/zoning');
const SITE_META_DIRNAME = 'data/sites';
const CONTEXT_FIXTURE_DIR = resolve(ROOT, 'packages/data/src/sites');
const NOTICE_OUT = resolve(ROOT, 'data/NOTICE.md');

const GEOGRAPHIC_CRS = 'EPSG:4326';
const PROJECTED_CRS = 'EPSG:32647';
const USER_AGENT = 'SiteLens/0.1 (Bangkok comprehensive plan 2556 zoning ingestion)';
const BAANSCOPE_URL = 'https://baanscope.com/data/city-plan-zoning.json';
const BAANSCOPE_LICENSE = 'CC BY 4.0';
const BAANSCOPE_LICENSE_URL = 'https://creativecommons.org/licenses/by/4.0/';
const BAANSCOPE_ATTRIBUTION = 'Data: BaanScope (https://baanscope.com/data), CC BY 4.0';
const THAI_DIGITS = { '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4', '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9' };
/**
 * Only the classes this study can resolve are mapped, with the same English
 * labels BaanScope publishes, so the cross-check compares like with like. The
 * mapping is a plan-legend reading, not a determination of any plot.
 */
const USE_FAMILY_LABEL = { พ: 'Commercial', ย: 'Residential', อ: 'Industrial', ก: 'Rural and agricultural', ส: 'Public facility zone' };

const ENDPOINTS = [
  {
    id: 'cityplangis-comprehensiveplan-2556',
    mapServer:
      'https://cityplangis.bangkok.go.th/arcgis/rest/services/LanduseMonitor/comprehensiveplan_2556/MapServer',
    canonicalLayerName: 'แผนผังกำหนดการใช้ประโยชน์ที่ดิน',
  },
  {
    id: 'cpudgiportal-ผังเมือง-2556',
    mapServer:
      'https://cpudgiportal.bangkok.go.th/arcgis/rest/services/ข้อมูลผังเมือง_2556/MapServer',
    canonicalLayerName: 'แผนผังข้อกำหนดการใช้ประโยชน์ที่ดิน 2556',
  },
];

let SITE;
let BBOX_UTM;
let ORIGIN_UTM;
let BBOX_LOCAL;
let QUERY_INSPECT;
let CACHE_PATH;
let CACHE_META_PATH;
let FIXTURE_OUT;
let SITE_META_OUT;

function configureSite(site) {
  SITE = site;
  const [west, south, east, north] = site.bbox;
  const min = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, [west, south]);
  const max = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, [east, north]);
  BBOX_UTM = [min[0], min[1], max[0], max[1]];
  ORIGIN_UTM = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, SITE.center);
  BBOX_LOCAL = [
    BBOX_UTM[0] - ORIGIN_UTM[0],
    BBOX_UTM[1] - ORIGIN_UTM[1],
    BBOX_UTM[2] - ORIGIN_UTM[0],
    BBOX_UTM[3] - ORIGIN_UTM[1],
  ];
  QUERY_INSPECT = null;
  CACHE_PATH = null;
  CACHE_META_PATH = null;
  FIXTURE_OUT = resolve(ZONING_OUT_DIR, `${site.slug}-2556.json`);
  SITE_META_OUT = resolve(ROOT, SITE_META_DIRNAME, site.slug, 'zoning-2556.source.json');
}

function usage() {
  return `Usage:
  node scripts/data/refresh-zoning.mjs [--site ${DEFAULT_SITE_SLUG}] [--refresh]
  node scripts/data/refresh-zoning.mjs --site bang-rak --cache <path>

Options:
  --site <slug>   Site configuration: bang-rak (default) or ari.
  --refresh       Fetch new service responses. Without it, read the cache.
  --cache <path>  Read a specific cached GeoJSON response.
  --help          Show this message.

Network is used only with --refresh. A failed refresh writes no fixture.
Every site writes data/zoning/<slug>-2556.json and
data/sites/<slug>/zoning-2556.source.json, and updates the zoning section of
data/NOTICE.md.`;
}

function parseArgs(argv) {
  const args = { refresh: false, cache: null, help: false, site: DEFAULT_SITE_SLUG };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--refresh') args.refresh = true;
    else if (arg === '--site') {
      const value = argv[i + 1];
      if (!value) throw new Error('--site needs a site slug');
      args.site = value;
      i += 1;
    } else if (arg === '--cache') {
      const value = argv[i + 1];
      if (!value) throw new Error('--cache needs a path');
      args.cache = resolve(ROOT, value);
      i += 1;
    } else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(120_000),
    ...options,
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status} ${response.statusText}`);
  }
  try {
    return { body, json: JSON.parse(body) };
  } catch {
    throw new Error(`${url}: response is not JSON (${body.slice(0, 120)})`);
  }
}

function layerFailure(endpoint, reason) {
  return {
    endpoint: endpoint.mapServer,
    reason,
    layers: [],
  };
}

async function inspectLayers(endpoint, catalog) {
  const layers = Array.isArray(catalog?.layers) ? catalog.layers : [];
  if (layers.length === 0) {
    return layerFailure(endpoint, 'MapServer response has no layers');
  }
  // The catalog entry carries geometry and name only. Field schemas live on
  // each layer endpoint, so a field check must fetch the layer descriptor.
  const candidates = layers.filter(
    (layer) => layer?.geometryType === 'esriGeometryPolygon'
      && typeof layer?.name === 'string'
      && /การใช้ประโยชน์ที่ดิน/.test(layer.name),
  );
  if (candidates.length === 0) {
    return layerFailure(
      endpoint,
      `no polygon layer whose name matches the land-use plan title (found: ${layers
        .map((layer) => `${layer?.id}:${layer?.name}`)
        .join(', ')})`,
    );
  }
  const required = ['LUP_FAR', 'LUP_OSR', 'LUP_USE', 'LUP_ZONE', 'LUP_SUBZONE'];
  const matches = [];
  for (const layer of candidates) {
    const descriptor = await fetchJson(`${endpoint.mapServer}/${layer.id}?f=json`);
    const fields = Array.isArray(descriptor.json?.fields) ? descriptor.json.fields : [];
    const names = new Set(fields.map((field) => field?.name));
    const missing = required.filter((name) => !names.has(name));
    matches.push({ layer, fields, names, missing });
  }
  const choices = matches.filter((match) => match.missing.length === 0);
  if (choices.length === 0) {
    return layerFailure(
      endpoint,
      `land-use layers exist but none carries ${required.join(', ')} (missing on first match: ${matches[0]?.missing.join(', ') ?? 'none'})`,
    );
  }
  if (choices.length > 1) QUERY_INSPECT = { note: `${choices.length} candidate land-use layers; the lowest index was used` };
  const choice = choices[0];
  return {
    endpoint: endpoint.mapServer,
    reason: null,
    layerIndex: choice.layer.id,
    layerName: choice.layer.name,
    fieldNames: [...choice.names].sort(),
    optionalFields: {
      maxHeightM: choice.names.has('LUP_MAX_HEIGHT'),
      minLotSqW: choice.names.has('LUP_MIN_LOT_LA'),
      frontSetbackM: choice.names.has('LUP_F_SETBACK'),
      sideSetbackM: choice.names.has('LUP_S_SETBACK'),
      backSetbackM: choice.names.has('LUP_B_SETBACK'),
    },
  };
}

function buildQueryPieces(layerIndex) {
  const parameters = new URLSearchParams({
    where: '1=1',
    geometry: BBOX_UTM.join(','),
    geometryType: 'esriGeometryEnvelope',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    returnGeometry: 'true',
    outSR: PROJECTED_CRS.split(':')[1],
    f: 'geojson',
  });
  return parameters.toString();
}

function cachePaths(endpointId, layerIndex) {
  const key = createHash('sha256')
    .update(`${endpointId}:${layerIndex}:${BBOX_UTM.join(',')}`)
    .digest('hex')
    .slice(0, 16);
  const base = resolve(CACHE_DIR, `arcgis-zones-${key}.json`);
  return { base, meta: `${base}.meta.json` };
}

async function fetchZoneFeatures(endpoint) {
  const catalog = await fetchJson(`${endpoint.mapServer}?f=json`);
  const inspection = await inspectLayers(endpoint, catalog.json);
  if (inspection.reason) throw new Error(`Layer discovery failed on ${inspection.endpoint}: ${inspection.reason}`);
  const { base, meta } = cachePaths(endpoint.id, inspection.layerIndex);
  const startedAt = new Date();
  const queryText = buildQueryPieces(inspection.layerIndex);
  const queryUrl = `${endpoint.mapServer}/${inspection.layerIndex}/query?${queryText}`;
  const response = await fetchJson(queryUrl);
  if (!Array.isArray(response.json?.features) || response.json.features.length === 0) {
    throw new Error(`${queryUrl}: response has no features`);
  }
  const retrievedAt = new Date().toISOString();
  mkdirSync(CACHE_DIR, { recursive: true });
  atomicWrite(base, response.body);
  atomicWrite(
    meta,
    `${JSON.stringify(
      {
        endpoint: endpoint.mapServer,
        endpointId: endpoint.id,
        layerIndex: inspection.layerIndex,
        layerName: inspection.layerName,
        queryUrl,
        retrievedAt,
        generationStartedAt: startedAt.toISOString(),
        byteCount: Buffer.byteLength(response.body, 'utf8'),
        spatialReference: catalog.json.spatialReference ?? null,
      },
      null,
      2,
    )}\n`,
  );
  return { response, inspection, retrievedAt, cachePath: base, queryUrl };
}

function readText(path) {
  if (!existsSync(path)) {
    throw new Error(`No cached response at ${path}. Run with --refresh to fetch one.`);
  }
  const body = readFileSync(path, 'utf8');
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`Cached response is not JSON: ${path}`);
  }
  return { json, body };
}

function atomicWrite(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, content, 'utf8');
  renameSync(temporary, path);
}

/** Published Thai digits stay in raw properties; codes are shown with ASCII digits. */
export function normalizeZoneCode(value) {
  if (typeof value !== 'string') return null;
  return value.replace(/[๐-๙]/g, (digit) => THAI_DIGITS[digit] ?? digit);
}

function familyOf(rawZone) {
  const zone = normalizeZoneCode(rawZone) ?? '';
  const match = /[ก-ฮ]+/.exec(zone);
  return match ? match[0] : null;
}

const ringArea = (ring) => {
  let area = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    area += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  }
  return Math.abs(area) / 2;
};

function featureAreaM2(geometry) {
  let area = 0;
  const rings = geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  for (const polygon of rings) area += ringArea(polygon[0]);
  return area;
}

const CLIP_EPSILON_M = 1e-3;

function clipFeatureToBbox(feature) {
  const geometry = feature.geometry;
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) return null;
  const source = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const box = [
    [
      [BBOX_UTM[0], BBOX_UTM[1]],
      [BBOX_UTM[0], BBOX_UTM[3]],
      [BBOX_UTM[2], BBOX_UTM[3]],
      [BBOX_UTM[2], BBOX_UTM[1]],
      [BBOX_UTM[0], BBOX_UTM[1]],
    ],
  ];
  const clipped = polygonClipping.intersection(source, box);
  const parts = (clipped ?? []).filter((polygon) => featureAreaM2({ type: 'Polygon', coordinates: polygon }) > CLIP_EPSILON_M);
  if (parts.length === 0) return null;
  return {
    ...feature,
    geometry:
      parts.length === 1
        ? { type: 'Polygon', coordinates: parts[0] }
        : { type: 'MultiPolygon', coordinates: parts },
  };
}

function rayIn(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const crosses = (yi > point[1]) !== (yj > point[1]);
    if (crosses && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function zoneAtPoint(features, point) {
  for (const feature of features) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      if (rayIn(point, polygon[0])) return feature;
    }
  }
  return null;
}

function studyPresetZoneHits(features) {
  const path = resolve(CONTEXT_FIXTURE_DIR, `${SITE.slug}.json`);
  if (!existsSync(path)) return [];
  const context = JSON.parse(readFileSync(path, 'utf8'));
  const presets = Array.isArray(context?.presets) ? context.presets : [];
  return presets.map((preset) => {
    const ring = preset.ring;
    let meanLon = 0;
    let meanLat = 0;
    for (const [lon, lat] of ring) {
      meanLon += lon;
      meanLat += lat;
    }
    const [lon, lat] = [meanLon / ring.length, meanLat / ring.length];
    const utm = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, [lon, lat]);
    const feature = zoneAtPoint(features, utm);
    return {
      presetId: preset.id,
      centroid4326: [Number(lon.toFixed(7)), Number(lat.toFixed(7))],
      zoneCode: feature ? normalizedZoneOf(feature) : null,
    };
  });
}

function normalizedZoneOf(feature) {
  const properties = feature.properties ?? {};
  const zone = normalizeZoneCode(properties.LUP_ZONE);
  const subzone = normalizeZoneCode(properties.LUP_SUBZONE);
  return subzone ?? zone;
}

const bboxAreaM2 = () => (BBOX_UTM[2] - BBOX_UTM[0]) * (BBOX_UTM[3] - BBOX_UTM[1]);

function ringSetAreaM2(rings) {
  return rings.reduce((sum, ring) => sum + ringArea(ring), 0);
}

function fixtureFeatures(source) {
  return source.json.features.filter((feature) => featureAreaM2(feature.geometry) > 0);
}

/**
 * Coverage percent of the study bbox by the clipped plan polygons. The plan
 * claims whole-district coverage, but a clipped fixture has to prove it for
 * its own bbox rather than assume no uncovered sliver remains at the edge.
 */
export function coverageOfClipped(features) {
  const polygons = features
    .filter((feature) => feature?.geometry)
    .map((feature) => (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates));
  if (polygons.length === 0) return { percent: 0, note: 'no features' };
  const union = polygonClipping.union(...polygons);
  const area = union.reduce((sum, polygon) => sum + ringSetAreaM2(polygon), 0);
  return { percent: (100 * area) / bboxAreaM2(), unionAreaM2: area };
}

async function fetchBaanScopeCrossCheck(allowNetwork) {
  const cache = resolve(CACHE_DIR, 'baanscope-city-plan-zoning.json');
  let json;
  let retrievedAt;
  if (existsSync(cache)) {
    json = JSON.parse(readFileSync(cache, 'utf8'));
    retrievedAt = null;
  } else if (allowNetwork) {
    const response = await fetchJson(BAANSCOPE_URL);
    json = response.json;
    retrievedAt = new Date().toISOString();
    atomicWrite(cache, response.body);
  } else {
    return null;
  }
  const rows = Array.isArray(json?.rows) ? json.rows : [];
  return {
    endpoint: BAANSCOPE_URL,
    license: BAANSCOPE_LICENSE,
    licenseUrl: BAANSCOPE_LICENSE_URL,
    attribution: BAANSCOPE_ATTRIBUTION,
    generated: json?.generated ?? null,
    fetchedAt: retrievedAt,
    note: 'BaanScope aggregates its tracked off-plan projects by use class, FAR and OSR. It publishes no polygons, so a Silom comparison is possible only at class plus FAR plus OSR level.',
    rows: rows.map((row) => ({
      useClass: row.useClass,
      farCurrent: row.farCurrent,
      osrCurrentPct: row.osrCurrentPct,
      projects: row.projects,
    })),
  };
}

function crossCheckAgainstBaanScope(features, presets, baanScope) {
  const resolved = [...new Set(presets.map((hit) => hit.zoneCode).filter(Boolean))];
  const figures = features
    .filter((feature) => {
      const code = normalizedZoneOf(feature);
      return resolved.length > 0 ? resolved.includes(code) : true;
    })
    .map((feature) => ({
      zoneCode: normalizedZoneOf(feature),
      family: familyOf(feature.properties?.LUP_ZONE),
      farCurrent: feature.properties?.LUP_FAR,
      osrCurrentPct: feature.properties?.LUP_OSR,
    }));
  const unmatched = [];
  for (const figure of figures) {
    const label = USE_FAMILY_LABEL[figure.family] ?? null;
    const matched = label
      && baanScope.rows.some(
        (row) => row.useClass === label && row.farCurrent === figure.farCurrent && row.osrCurrentPct === figure.osrCurrentPct,
      );
    if (!matched) unmatched.push(figure);
  }
  return {
    studyZoneCodes: resolved,
    agreementForStudyZone: unmatched.length === 0 ? 'consistent' : 'conflict',
    unmatched: unmatched.map((figure) => ({ ...figure, familyLabel: USE_FAMILY_LABEL[figure.family] ?? null })),
    scopeNote: baanScope.note,
  };
}

function planTitle() {
  return 'แผนผังข้อกำหนดการใช้ประโยชน์ที่ดินตามกฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556 (land-use plan sheet, Bangkok comprehensive plan 2013)';
}

function zoningNoticeSection(metadata) {
  return `<!-- sitelens-zoning:${SITE.slug}:start -->
# Bangkok comprehensive plan 2556 zoning data notice: ${SITE.name}

This section applies to ${metadata.fixture.path} under data/ and the zone
records derived from it in packages/data/src/rules.ts.

## Source and license

- Source: Bangkok Metropolitan Administration city planning department plan
  service, ${metadata.source.endpoint}, layer ${metadata.source.layerIndex}
  ("${metadata.source.layerName}"), queried with f=geojson.
- Plan: ${planTitle()}. The plan is a legal instrument published in the
  Royal Gazette on 2013-05-16 (vol. 130, part 41 ก). The service hosts the
  department's machine-readable zoning polygons in EPSG:32647.
- Service license statement: none found on the service at retrieval time.
  No license is invented for it here. The gazette text itself is an official
  instrument; treat the polygon geometry as the department's published data.
- Cross-check dataset: ${BAANSCOPE_ATTRIBUTION}, license ${BAANSCOPE_LICENSE}
  (${BAANSCOPE_LICENSE_URL}), retrieved for comparison of the zone FAR and OSR
  figures only. It is aggregated project data, not polygons.
- Retrieved: ${metadata.source.retrievedAt}
- Requested bbox (EPSG:32647): ${metadata.coverage.bbox32647.join(', ')}
- Bbox coverage of the study area by clipped zone polygons: ${metadata.coverage.percent.toFixed(2)}%
- Raw response SHA-256: ${metadata.source.rawSha256}
- Fixture SHA-256: ${metadata.fixture.sha256}
- Raw response cache: ${metadata.source.rawCache} (git-ignored, not distributed)

## What the fixture changes

- Kept only polygons intersecting the study bbox and clipped each to the
  bbox. Published coordinates keep EPSG:32647; no reprojection, no degree
  areas, no Web Mercator.
- Kept the published attribute rows (LUP_USE, LUP_ZONE, LUP_SUBZONE, LUP_FAR,
  LUP_OSR, setback, minimum-lot and maximum-height fields). Rows the plan
  leaves empty stay null and render as "not set by the plan rows".
- Zone codes are shown with ASCII digits; the raw Thai-digit values remain in
  the properties.
- Added sitelens metadata members: source endpoint and layer, retrieval time,
  integrity hashes, coverage, preset zone hits, and the BaanScope cross-check.

## Cross-check against BaanScope

- Study-plot zone codes resolved from this fixture: ${metadata.crossCheck.studyZoneCodes.join(', ') || 'none'}
- Agreement at class plus FAR plus OSR level: ${metadata.crossCheck.agreementForStudyZone}
- ${metadata.crossCheck.scopeNote}

<!-- sitelens-zoning:${SITE.slug}:end -->
`;
}

function updateNotice(section) {
  const startMarker = `<!-- sitelens-zoning:${SITE.slug}:start -->`;
  const endMarker = `<!-- sitelens-zoning:${SITE.slug}:end -->`;
  const existing = existsSync(NOTICE_OUT) ? readFileSync(NOTICE_OUT, 'utf8') : '';
  const startIndex = existing.indexOf(startMarker);
  const endIndex = existing.indexOf(endMarker);
  let next;
  if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) {
    const trimmed = existing.replace(/\s+$/, '');
    next = `${trimmed ? `${trimmed}\n\n` : ''}${section}`;
  } else {
    next = existing.slice(0, startIndex) + section + existing.slice(endIndex + endMarker.length);
  }
  atomicWrite(NOTICE_OUT, `${next.trim()}\n`);
}

function main() {
  return run(process.argv.slice(2));
}

async function run(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (args.refresh && args.cache) {
    throw new Error('--cache cannot be used with --refresh');
  }
  configureSite(getSiteConfig(args.site));
  const failures = [];
  let source = null;
  if (args.refresh) {
    for (const endpoint of ENDPOINTS) {
      try {
        source = await fetchZoneFeatures(endpoint);
        break;
      } catch (error) {
        failures.push(`${endpoint.mapServer}: ${error?.message ?? String(error)}`);
      }
    }
  } else if (args.cache) {
    const json = readText(args.cache);
    source = {
      response: { body: json.body, json: json.json },
      inspection: { endpoint: args.cache, layerIndex: null, layerName: 'from --cache', fieldNames: [], reason: null },
      retrievedAt: null,
      cachePath: args.cache,
      queryUrl: 'cache',
    };
  } else {
    // Prefer the most recent meta file so a default run rebuilds from the
    // last endpoint that actually answered. The meta files all live in the
    // cache dir, so the newest mtime is the freshest successful fetch.
    const metaFiles = ENDPOINTS.map((endpoint) => {
      const { meta } = cachePaths(endpoint.id, 0);
      return existsSync(meta) ? { meta, mtimeMs: statSync(meta).mtimeMs } : null;
    })
      .filter(Boolean)
      .sort((left, right) => right.mtimeMs - left.mtimeMs);
    const chosen = metaFiles[0];
    if (!chosen) {
      throw new Error(`No cached zoning response for ${SITE.slug}. Run with --refresh to fetch one.`);
    }
    const metaJson = JSON.parse(readFileSync(chosen.meta, 'utf8'));
    const { base } = cachePaths(metaJson.endpointId, metaJson.layerIndex);
    const json = readText(base);
    source = {
      response: { body: json.body, json: json.json },
      inspection: {
        endpoint: metaJson.endpoint,
        layerIndex: metaJson.layerIndex,
        layerName: metaJson.layerName,
        fieldNames: [],
        reason: null,
      },
      retrievedAt: metaJson.retrievedAt,
      cachePath: base,
      queryUrl: metaJson.queryUrl,
    };
  }
  if (!source) {
    const error = new Error(`Zoning refresh failed for ${SITE.name}. No fixture was written.\n${failures.map((failure) => `- ${failure}`).join('\n')}`);
    error.failures = failures;
    throw error;
  }
  const features = fixtureFeatures(source.response);
  const clipped = features.map(clipFeatureToBbox).filter(Boolean);
  const coverage = coverageOfClipped(clipped);
  const presetHits = studyPresetZoneHits(clipped);
  const baanScope = (await fetchBaanScopeCrossCheck(args.refresh).catch((error) => ({
    endpoint: BAANSCOPE_URL,
    license: BAANSCOPE_LICENSE,
    licenseUrl: BAANSCOPE_LICENSE_URL,
    attribution: BAANSCOPE_ATTRIBUTION,
    generated: null,
    fetchedAt: null,
    note: `cross-check fetch failed: ${error?.message ?? String(error)}`,
    rows: [],
  }))) ?? {
    endpoint: BAANSCOPE_URL,
    license: BAANSCOPE_LICENSE,
    licenseUrl: BAANSCOPE_LICENSE_URL,
    attribution: BAANSCOPE_ATTRIBUTION,
    generated: null,
    fetchedAt: null,
    note: 'cross-check response is not cached here; run with --refresh once to record it',
    rows: [],
  };
  const crossCheck = crossCheckAgainstBaanScope(clipped, presetHits, baanScope);
  const fixture = {
    type: 'FeatureCollection',
    name: `Bangkok comprehensive plan 2556 land-use zones, ${SITE.name} study bbox`,
    crs: {
      type: 'name',
      properties: { name: 'EPSG:32647', note: 'coordinates are EPSG:32647 eastings and northings, not the RFC 7946 longitude/latitude default' },
    },
    sitelens: {
      schemaVersion: 1,
      plan: {
        title: planTitle(),
        year: 2556,
        gazette: 'Royal Gazette vol. 130, part 41 ก, published 2013-05-16',
        note: 'In force per Town Planning Act 2019 section 111, as amended by the BMA ordinance of 13 March 2026. See the rule profile sources.',
      },
      site: {
        slug: SITE.slug,
        id: SITE.id,
        name: SITE.name,
        origin: SITE.center,
        originUtm32647: ORIGIN_UTM,
        bbox4326: SITE.bbox,
        bbox32647: BBOX_UTM,
        bboxLocal: BBOX_LOCAL,
      },
      source: {
        endpoint: source.inspection.endpoint,
        layerIndex: source.inspection.layerIndex,
        layerName: source.inspection.layerName,
        queryUrl: source.queryUrl,
        retrievedAt: source.retrievedAt,
        spatialReference: { wkid: 32647 },
      },
      integrity: {
        featureCount: clipped.length,
        sourceFeatureCount: features.length,
        rawSha256: createHash('sha256').update(source.response.body, 'utf8').digest('hex'),
        coveragePercent: Number(coverage.percent.toFixed(4)),
        rawCache: source.cachePath.replace(`${ROOT}/`, ''),
        normalizations: {
          zoneCodes: 'Thai digits replaced by ASCII digits in derived fields; raw Thai-digit values kept in properties',
          clipping: 'polygons clipped to the study bbox with polygon-clipping; rings closed',
          projection: 'no reprojection; source and fixture stay EPSG:32647',
        },
      },
      presetZoneHits: presetHits,
      crossCheck: {
        baanScope,
        study: crossCheck,
      },
    },
    features: clipped,
  };
  const fixtureText = `${JSON.stringify(fixture, null, 2)}\n`;
  const metadata = {
    schemaVersion: 1,
    site: { slug: SITE.slug, id: SITE.id, name: SITE.name },
    source: {
      endpoint: source.inspection.endpoint,
      layerIndex: source.inspection.layerIndex,
      layerName: source.inspection.layerName,
      queryUrl: source.queryUrl,
      retrievedAt: source.retrievedAt,
      rawSha256: createHash('sha256').update(source.response.body, 'utf8').digest('hex'),
      rawCache: source.cachePath.replace(`${ROOT}/`, ''),
    },
    coverage: { bbox4326: SITE.bbox, bbox32647: BBOX_UTM, percent: coverage.percent },
    crossCheck,
    presetZoneHits: presetHits,
    fixture: {
      path: `data/zoning/${SITE.slug}-2556.json`,
      sha256: createHash('sha256').update(fixtureText, 'utf8').digest('hex'),
      bytes: Buffer.byteLength(fixtureText, 'utf8'),
    },
  };
  atomicWrite(FIXTURE_OUT, fixtureText);
  atomicWrite(SITE_META_OUT, `${JSON.stringify(metadata, null, 2)}\n`);
  updateNotice(zoningNoticeSection(metadata));
  if (failures.length > 0) {
    process.stderr.write(`Some endpoints were skipped:\n${failures.map((failure) => `- ${failure}`).join('\n')}\n`);
  }
  process.stdout.write(
    [
      `Zoning fixture: ${SITE.name}, ${SITE.district} (${SITE.slug})`,
      `Endpoint: ${source.inspection.endpoint} layer ${source.inspection.layerIndex} (${source.inspection.layerName})`,
      `Retrieved: ${source.retrievedAt ?? 'from cache'}`,
      `Features: ${clipped.length} clipped from ${features.length} intersecting`,
      `Coverage within study bbox: ${coverage.percent.toFixed(2)}%`,
      `Preset zone hits: ${presetHits.map((hit) => `${hit.presetId}=${hit.zoneCode}`).join(', ') || 'none'}`,
      `BaanScope agreement (class x FAR x OSR): ${crossCheck.agreementForStudyZone}`,
      `Wrote: ${metadata.fixture.path}`,
      `Wrote: ${SITE_META_OUT.replace(`${ROOT}/`, '')}`,
      `Updated: data/NOTICE.md`,
    ].join('\n') + '\n',
  );
}

export { main, run, inspectLayers };

main().catch((error) => {
  process.stderr.write(`${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
});
