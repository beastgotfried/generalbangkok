#!/usr/bin/env node
/**
 * Refresh the SiteLens physical-constraint rail evidence from OpenStreetMap.
 *
 * Physical constraints split honest questions from known facts. This script
 * supplies the facts that are genuinely open data: rail alignments that cross
 * the study bbox, and the rail stations that serve it. Everything else the
 * constraints model states (subsoil, subsidence, flood, buried utilities)
 * comes from citable literature or from named enquiries, not from here.
 *
 * Default mode reads the cached Overpass response. Network access happens only
 * with --refresh. The application never calls this script at startup.
 *
 * Usage:
 *   node scripts/data/refresh-constraints.mjs --refresh
 *   node scripts/data/refresh-constraints.mjs
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import proj4 from 'proj4';
import { DEFAULT_SITE_SLUG, getSiteConfig } from './sites.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const CACHE_DIR = resolve(ROOT, 'data/cache');
const FIXTURE_OUT = resolve(ROOT, 'packages/data/src/constraints-rail.json');
const SOURCE_OUT_ROOT = resolve(ROOT, 'data/constraints-source.json');
const NOTICE_OUT_ROOT = resolve(ROOT, 'data/NOTICE.md');

const GEOGRAPHIC_CRS = 'EPSG:4326';
const PROJECTED_CRS = 'EPSG:32647';
const OSM_BASE_URL = 'https://www.openstreetmap.org';
const ODBL_URL = 'https://opendatacommons.org/licenses/odbl/1-0/';
const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const USER_AGENT = 'SiteLens/0.1 (OpenStreetMap ODbL rail constraint ingestion)';

/**
 * A station just outside the study bbox still constrains the block inside it:
 * entrances, ventilation structures and crowd-management corridors reach past
 * the station box. Sala Daeng (BTS) and Si Lom (MRT), the two stations most
 * associated with Silom, both fall just beyond the east edge. Padding the
 * station query by this distance lets the fixture state each station's real
 * position instead of pretending a silent absence.
 */
const STATION_PAD_M = 600;

/**
 * Mainline rail tags to keep. Bangkok maps its elevated BTS tracks under
 * railway=subway with bridge=viaduct, so classification uses bridge/layer,
 * never the tag spelling at face value. Platforms and entrances are dropped:
 * the station node carries what the panel needs, and keeping every auxiliary
 * way would inflate the layer with structure a reader cannot check.
 */
const RAIL_WAYS = new Set(['subway', 'rail', 'light_rail', 'monorail', 'tram']);

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

let SITE;
let BBOX;
let CENTER;
let ORIGIN_UTM;
let STATION_BBOX;
let OVERPASS_QUERY;
let QUERY_SHA256;
let CACHE_KEY;
let CACHE_PATH;
let CACHE_META_PATH;

function configureSite(site) {
  SITE = site;
  BBOX = site.bbox;
  CENTER = site.center;
  ORIGIN_UTM = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, CENTER);
  STATION_BBOX = paddedBbox(BBOX, STATION_PAD_M);
  OVERPASS_QUERY = buildQuery(BBOX, STATION_BBOX);
  QUERY_SHA256 = createHash('sha256').update(OVERPASS_QUERY, 'utf8').digest('hex');
  CACHE_KEY = QUERY_SHA256.slice(0, 16);
  CACHE_PATH = resolve(CACHE_DIR, `rail-${CACHE_KEY}.json`);
  CACHE_META_PATH = `${CACHE_PATH}.meta.json`;
}

/** Extend a [west, south, east, north] bbox by `padM` metres on every side. */
function paddedBbox(bbox, padM) {
  const lat = (bbox[1] + bbox[3]) / 2;
  const dLat = padM / 111_132.954;
  const dLon = padM / (111_319.49 * Math.cos((lat * Math.PI) / 180));
  return [bbox[0] - dLon, bbox[1] - dLat, bbox[2] + dLon, bbox[3] + dLat];
}

function buildQuery(bbox, stationBbox) {
  const value = (number) => number.toFixed(4);
  const railWays = [...RAIL_WAYS].map((railway) => railway).join('|');
  return `[out:json][timeout:180];
(
  way["railway"~"^(${railWays})$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  way["railway"="ventilation_shaft"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  node["railway"~"^(station|halt)$"]["station"="subway"](${value(stationBbox[1])},${value(stationBbox[0])},${value(stationBbox[3])},${value(stationBbox[2])});
);
out meta geom;`;
}

const project = (lonLat) => {
  const [easting, northing] = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, [lonLat[0], lonLat[1]]);
  return [easting - ORIGIN_UTM[0], northing - ORIGIN_UTM[1]];
};

const round7 = (value) => Math.round(value * 1e7) / 1e7;
const round1 = (value) => Math.round(value * 10) / 10;
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const lonLat = (point) => [round7(point[0]), round7(point[1])];

function usage() {
  return `Usage:
  node scripts/data/refresh-constraints.mjs [--site ${DEFAULT_SITE_SLUG}] [--refresh]
  node scripts/data/refresh-constraints.mjs --cache <path>

Options:
  --site <slug>   Site configuration. Only the default site updates data/NOTICE.md.
  --refresh       Fetch a new Overpass response. Without it, read the cache.
  --cache <path>  Read a specific cached Overpass JSON response.
  --help          Show this message.

Network is used only with --refresh. A failed refresh writes no fixture.
Every run writes packages/data/src/constraints-rail.json and
data/constraints-source.json metadata for the default site.`;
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

async function fetchOverpass() {
  const failures = [];
  for (const endpoint of ENDPOINTS) {
    const startedAt = new Date();
    try {
      process.stderr.write(`Fetching ${SITE.name} rail Overpass: ${endpoint}\n`);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
        signal: AbortSignal.timeout(180_000),
      });
      const body = await response.text();
      if (!response.ok) {
        failures.push(`${endpoint}: HTTP ${response.status} ${response.statusText}`);
        continue;
      }
      let json;
      try {
        json = JSON.parse(body);
      } catch {
        failures.push(`${endpoint}: response is not JSON (${body.slice(0, 120)})`);
        continue;
      }
      const osmTimestamp = json?.osm3s?.timestamp_osm_base;
      if (!Array.isArray(json?.elements)) {
        failures.push(`${endpoint}: response has no OSM elements array`);
        continue;
      }
      if (typeof osmTimestamp !== 'string' || Number.isNaN(Date.parse(osmTimestamp))) {
        failures.push(`${endpoint}: response has no valid osm3s.timestamp_osm_base`);
        continue;
      }
      const retrievedAt = new Date().toISOString();
      mkdirSync(CACHE_DIR, { recursive: true });
      atomicWrite(CACHE_PATH, body);
      atomicWrite(
        CACHE_META_PATH,
        `${JSON.stringify(
          {
            endpoint,
            query: OVERPASS_QUERY,
            querySha256: QUERY_SHA256,
            retrievedAt,
            osmTimestamp,
            bytes: Buffer.byteLength(body, 'utf8'),
            httpStatus: response.status,
            contentType: response.headers.get('content-type'),
            generationStartedAt: startedAt.toISOString(),
          },
          null,
          2,
        )}\n`,
      );
      return { body, json, endpoint, retrievedAt, osmTimestamp, cachePath: CACHE_PATH };
    } catch (error) {
      failures.push(`${endpoint}: ${error?.message ?? String(error)}`);
    }
  }
  const error = new Error(
    `Overpass refresh failed for ${SITE.name}. No constraint fixture was written.\n${failures
      .map((failure) => `- ${failure}`)
      .join('\n')}`,
  );
  error.failures = failures;
  throw error;
}

function readCached(cachePath) {
  if (!existsSync(cachePath)) {
    throw new Error(
      `No cached Overpass response at ${cachePath}. Run with --refresh to fetch one.`,
    );
  }
  const body = readFileSync(cachePath, 'utf8');
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`Cached response is not JSON: ${cachePath}`);
  }
  const metaPath = `${cachePath}.meta.json`;
  let meta = null;
  if (existsSync(metaPath)) meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  if (meta?.querySha256 && meta.querySha256 !== QUERY_SHA256) {
    throw new Error(
      `Cached response metadata does not match the current ${SITE.name} query: ${cachePath}`,
    );
  }
  const osmTimestamp = json?.osm3s?.timestamp_osm_base;
  if (typeof osmTimestamp !== 'string' || Number.isNaN(Date.parse(osmTimestamp))) {
    throw new Error(`Cached response has no valid osm3s.timestamp_osm_base: ${cachePath}`);
  }
  return {
    body,
    json,
    endpoint: meta?.endpoint ?? 'unknown (cached response without metadata)',
    retrievedAt: meta?.retrievedAt ?? statSync(cachePath).mtime.toISOString(),
    osmTimestamp,
    cachePath,
  };
}

function normalizeRing(points) {
  const output = [];
  for (const point of points) {
    const rounded = lonLat(point);
    if (!output.length || !samePoint(output[output.length - 1], rounded)) output.push(rounded);
  }
  return output;
}

function pointInBbox([lon, lat]) {
  const epsilon = 1e-10;
  return (
    lon >= BBOX[0] - epsilon &&
    lon <= BBOX[2] + epsilon &&
    lat >= BBOX[1] - epsilon &&
    lat <= BBOX[3] + epsilon
  );
}

function clipSegment(p0, p1) {
  let t0 = 0;
  let t1 = 1;
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const checks = [
    [-dx, p0[0] - BBOX[0]],
    [dx, BBOX[2] - p0[0]],
    [-dy, p0[1] - BBOX[1]],
    [dy, BBOX[3] - p0[1]],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return [
    [round7(p0[0] + t0 * dx), round7(p0[1] + t0 * dy)],
    [round7(p0[0] + t1 * dx), round7(p0[1] + t1 * dy)],
  ];
}

/** Split a polyline into the parts that fall inside the bbox. */
function clipPolyline(points) {
  const parts = [];
  let current = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const clipped = clipSegment(points[i], points[i + 1]);
    if (!clipped) {
      if (current.length >= 2) parts.push(current);
      current = [];
      continue;
    }
    const [start, end] = clipped;
    if (!current.length) current = [start];
    else if (!samePoint(current[current.length - 1], start)) {
      if (current.length >= 2) parts.push(current);
      current = [start];
    }
    current.push(end);
    if (!samePoint(end, points[i + 1])) {
      if (current.length >= 2) parts.push(current);
      current = [];
    }
  }
  if (current.length >= 2) parts.push(current);
  return parts
    .map((part) => normalizeRing(part))
    .filter((part) => part.length >= 2)
    .filter((part) => lengthMetres(part) >= 3);
}

function lengthMetres(points) {
  let length = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = project(points[i]);
    const b = project(points[i + 1]);
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return length;
}

function displayName(tags) {
  return tags['name:en'] || tags.name || null;
}

function compareIds(a, b) {
  const pattern = /^(way|node)\/(\d+)/;
  const left = pattern.exec(a.id);
  const right = pattern.exec(b.id);
  if (left && right) {
    if (left[1] !== right[1]) return left[1] < right[1] ? -1 : 1;
    const difference = Number(left[2]) - Number(right[2]);
    if (difference !== 0) return difference;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Straight-line distance in EPSG:32647 local metres from a geographic point to
 * the nearest study-bbox edge; 0 when the point is inside. Degrees must never
 * stand in for metres here: the bbox corners are projected first and the
 * distance is taken to the resulting local-min/max rectangle.
 */
function distanceToBboxM(point) {
  const corners = [
    project([BBOX[0], BBOX[1]]),
    project([BBOX[2], BBOX[1]]),
    project([BBOX[0], BBOX[3]]),
    project([BBOX[2], BBOX[3]]),
  ];
  const minX = Math.min(...corners.map((corner) => corner[0]));
  const maxX = Math.max(...corners.map((corner) => corner[0]));
  const minY = Math.min(...corners.map((corner) => corner[1]));
  const maxY = Math.max(...corners.map((corner) => corner[1]));
  const local = project(point);
  const inside = local[0] >= minX && local[0] <= maxX && local[1] >= minY && local[1] <= maxY;
  if (inside) return 0;
  const dX = Math.max(minX - local[0], 0, local[0] - maxX);
  const dY = Math.max(minY - local[1], 0, local[1] - maxY);
  if (dX > 0 && dY > 0) return Math.hypot(dX, dY);
  return Math.max(dX, dY);
}

function buildConstraints(source) {
  const elements = source.json.elements;
  const warnings = [];
  const stats = {
    sourceWays: 0,
    sourceNodes: 0,
    waysSkippedTag: 0,
    waysClippedAway: 0,
    stationsDroppedUnnamed: 0,
    stationsInside: 0,
    stationsOutside: 0,
  };

  const lines = [];
  const shafts = [];
  for (const element of elements) {
    if (element.type !== 'way') continue;
    const tags = element.tags ?? {};
    if (!Array.isArray(element.geometry) || element.geometry.length < 2) continue;
    if (tags.railway === 'ventilation_shaft') {
      stats.sourceWays += 1;
      // Shaft buildings are context records, not rail lines; the panel names
      // them, it does not draw them. A way only partly inside the bbox keeps
      // a flag instead of an invented footprint.
      const ring = element.geometry.map((point) => [point.lon, point.lat]);
      shafts.push({
        id: `way/${element.id}`,
        ...(displayName(tags) ? { name: displayName(tags) } : {}),
        fullyInsideBbox: ring.every(pointInBbox),
      });
      continue;
    }
    if (!RAIL_WAYS.has(tags.railway)) {
      stats.sourceWays += 1;
      stats.waysSkippedTag += 1;
      continue;
    }
    stats.sourceWays += 1;
    const parts = clipPolyline(element.geometry.map((point) => [point.lon, point.lat]));
    if (!parts.length) {
      stats.waysClippedAway += 1;
      warnings.push(`way/${element.id}: no part of the rail way falls inside the bbox`);
      continue;
    }
    for (let index = 0; index < parts.length; index += 1) {
      const line = parts[index];
      // Every coordinate comes from the Overpass response; the line is clipped
      // to the declared bbox, which keeps the fixture honest by construction.
      const id = parts.length === 1 ? `way/${element.id}` : `way/${element.id}/${index + 1}`;
      lines.push({
        id,
        line,
        lengthM: round1(lengthMetres(line)),
        railway: tags.railway,
        ...(displayName(tags) ? { name: displayName(tags) } : {}),
        ...(typeof tags.network === 'string' ? { network: tags.network } : {}),
        ...(typeof tags.operator === 'string' ? { operator: tags.operator } : {}),
        ...(typeof tags.ref === 'string' ? { ref: tags.ref } : {}),
        ...(typeof tags.tunnel === 'string' ? { tunnel: tags.tunnel } : {}),
        ...(typeof tags.bridge === 'string' ? { bridge: tags.bridge } : {}),
        ...(typeof tags.layer === 'string' ? { layer: tags.layer } : {}),
        // OSM contributors themselves marked some tunnel alignments
        // approximate; the note is preserved because silently correcting it
        // would upgrade the evidence the panel promises.
        ...(typeof tags.note === 'string' ? { note: tags.note } : {}),
      });
    }
  }
  lines.sort(compareIds);

  const stations = [];
  const seenStationIds = new Set();
  for (const element of elements) {
    if (element.type !== 'node') continue;
    const tags = element.tags ?? {};
    const isStation =
      (tags.railway === 'station' || tags.railway === 'halt') && tags.station === 'subway';
    if (!isStation) continue;
    stats.sourceNodes += 1;
    if (seenStationIds.has(`node/${element.id}`)) continue;
    seenStationIds.add(`node/${element.id}`);
    if (!displayName(tags) && !tags.ref) {
      stats.stationsDroppedUnnamed += 1;
      warnings.push(`node/${element.id}: station carries no name or ref; dropped`);
      continue;
    }
    const point = [element.lon, element.lat];
    const metres = distanceToBboxM(point);
    const insideBbox = metres === 0;
    if (insideBbox) stats.stationsInside += 1;
    else stats.stationsOutside += 1;
    stations.push({
      id: `node/${element.id}`,
      lonLat: lonLat(point),
      insideBbox,
      distanceToBboxM: Math.round(metres / 10) * 10,
      ...(displayName(tags) ? { name: displayName(tags) } : {}),
      ...(typeof tags.network === 'string' ? { network: tags.network } : {}),
      ...(typeof tags.ref === 'string' ? { ref: tags.ref } : {}),
      ...(typeof tags.operator === 'string' ? { operator: tags.operator } : {}),
    });
  }
  // Nearest first, inside bbox before outside: the order the panel lists them.
  stations.sort(
    (a, b) => Number(!a.insideBbox) - Number(!b.insideBbox) || a.distanceToBboxM - b.distanceToBboxM,
  );

  const counts = {
    lines: lines.length,
    linesMetres: round1(lines.reduce((sum, line) => sum + line.lengthM, 0)),
    shafts: shafts.length,
    stations: stations.length,
    stationsInside: stats.stationsInside,
    stationsOutside: stats.stationsOutside,
  };

  const sourceNote = [
    'OpenStreetMap rail extract through the Overpass API for the physical-constraints panel.',
    `Site ${SITE.name}, ${SITE.district}.`,
    `Endpoint ${source.endpoint}.`,
    `Query SHA-256 ${QUERY_SHA256}.`,
    `OSM base timestamp ${source.osmTimestamp}.`,
    `Retrieved ${source.retrievedAt}.`,
    `Rail lines clipped to the declared bbox; stations recorded within a ${STATION_PAD_M} m pad with a computed distance to the bbox.`,
    'License ODbL 1.0; attribution is required.',
  ].join(' ');

  const fixture = {
    schemaVersion: 1,
    site: {
      slug: SITE.slug,
      id: SITE.id,
      name: SITE.name,
      district: SITE.district,
    },
    origin: CENTER,
    bbox: BBOX,
    stationPadM: STATION_PAD_M,
    lines,
    shafts,
    stations,
    sources: [
      {
        id: 'osm-overpass-rail',
        title: 'OpenStreetMap rail extract: lines and stations around Silom, Bang Rak, Bangkok',
        url: SITE.osmUrl,
        publisher: 'OpenStreetMap contributors',
        license: 'ODbL 1.0',
        retrievedAt: source.retrievedAt,
        note: sourceNote,
      },
    ],
    attribution:
      '© OpenStreetMap contributors. Rail alignment and station data are available under the Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright. Mapped alignments are volunteer geometry, not the protected-corridor boundary of any legal instrument.',
    dataTimestamp: source.osmTimestamp,
  };

  return { fixture, counts, stats, warnings, querySha256: QUERY_SHA256, cachePath: source.cachePath };
}

function atomicWrite(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, content, 'utf8');
  renameSync(temporary, path);
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}

function stripFixtureChecksum(note) {
  return note.replace(/ Fixture SHA-256 [0-9a-f]{64}\./g, '');
}

function fixtureHash(fixture) {
  const copy = JSON.parse(JSON.stringify(fixture));
  for (const source of copy.sources) {
    if (typeof source.note === 'string') source.note = stripFixtureChecksum(source.note);
  }
  return createHash('sha256').update(JSON.stringify(canonicalize(copy)), 'utf8').digest('hex');
}

function addFixtureChecksum(fixture, hash) {
  const source = fixture.sources.find((candidate) => candidate.id === 'osm-overpass-rail');
  if (!source) throw new Error('Source osm-overpass-rail is absent from the fixture');
  source.note = `${source.note} Fixture SHA-256 ${hash}.`;
}

function noticeSection(metadata) {
  return `<!-- constraints-rail:start -->
## Rail constraint supplement: OpenStreetMap rail extract

This section applies to \`packages/data/src/constraints-rail.json\`, fed by
\`scripts/data/refresh-constraints.mjs\`. The file is a Derivative Database of
OpenStreetMap data. Distribution must keep the ODbL 1.0 terms, attribution,
and share-alike terms. This statement is not legal advice.

- Source: OpenStreetMap contributors, ${OSM_BASE_URL}
- License: Open Data Commons Open Database License (ODbL) 1.0, ${ODBL_URL}
- Copyright and attribution: ${OSM_COPYRIGHT_URL}
- Overpass endpoint: ${metadata.source.endpoint}
- OSM data timestamp: ${metadata.source.osmTimestamp}
- Retrieved: ${metadata.source.retrievedAt}
- Query SHA-256: ${metadata.source.querySha256}
- Raw response SHA-256: ${metadata.source.rawSha256}
- Fixture SHA-256: ${metadata.fixture.sha256}
- Rail lines: ${metadata.counts.lines} (${metadata.counts.linesMetres} m inside the bbox)
- Ventilation-shaft ways: ${metadata.counts.shafts}
- Stations: ${metadata.counts.stations} (${metadata.counts.stationsInside} inside the bbox, ${metadata.counts.stationsOutside} recorded within a ${metadata.stationPadM} m pad)

The raw Overpass response cache path is ${metadata.source.rawCache}. The file
is not distributed in the repository.

### Changes to the source data

- Selected mainline rail ways and ventilation-shaft ways inside the declared
  study bbox, and subway stations within a ${metadata.stationPadM} m pad around it.
- Clipped rail lines to the bbox and split disjoint parts. Dropped parts shorter
  than 3 m. Every coordinate comes from the Overpass response.
- Dropped station nodes without a name or ref; a station outside the bbox keeps
  its computed straight-line distance to the bbox (EPSG:32647 local metres) and
  an inside/outside flag.
- Sorted records by OSM type and numeric ID. No geometry is invented; platform
  and entrance ways are not part of this layer.
<!-- constraints-rail:end -->
`;
}

function updateRootNotice(section) {
  const existing = existsSync(NOTICE_OUT_ROOT) ? readFileSync(NOTICE_OUT_ROOT, 'utf8') : '';
  const start = '<!-- constraints-rail:start -->';
  const end = '<!-- constraints-rail:end -->';
  const startIndex = existing.indexOf(start);
  const endIndex = existing.lastIndexOf(end);
  let next;
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    next = `${existing.trimEnd()}\n\n${section}`;
  } else {
    const innerStart = existing.indexOf('\n', startIndex) + 1;
    next = `${existing.slice(0, innerStart)}${section.slice(section.indexOf('\n') + 1)}${existing.slice(endIndex)}`;
  }
  // refresh-context.mjs rewrites this file from scratch, so this section can
  // vanish behind a later context refresh; running this script again restores
  // it, and the markers keep a re-run from duplicating the section.
  atomicWrite(NOTICE_OUT_ROOT, next);
}

function writeOutputs(result, sourceConfig) {
  const { fixture, counts, stats, warnings, querySha256 } = result;
  const sha256 = fixtureHash(fixture);
  addFixtureChecksum(fixture, sha256);
  const rawSha256 = createHash('sha256').update(sourceConfig.body, 'utf8').digest('hex');
  const fixtureText = `${JSON.stringify(fixture, null, 2)}\n`;
  const metadata = {
    schemaVersion: 1,
    site: {
      slug: SITE.slug,
      default: Boolean(SITE.default),
    },
    source: {
      id: 'osm-overpass-rail',
      provider: 'OpenStreetMap',
      endpoint: sourceConfig.endpoint,
      query: OVERPASS_QUERY,
      querySha256,
      rawSha256,
      retrievedAt: sourceConfig.retrievedAt,
      osmTimestamp: sourceConfig.osmTimestamp,
      license: 'ODbL 1.0',
      licenseUrl: ODBL_URL,
      copyrightUrl: OSM_COPYRIGHT_URL,
      attribution: fixture.attribution,
      rawCache: `${sourceConfig.cachePath.replace(`${ROOT}/`, '')} (git-ignored)`,
    },
    coverage: {
      center: CENTER,
      bbox: BBOX,
      bboxOrder: 'west, south, east, north',
      stationPadM: STATION_PAD_M,
      stationBbox: STATION_BBOX,
    },
    counts,
    fixture: {
      path: 'packages/data/src/constraints-rail.json',
      sha256,
      bytes: Buffer.byteLength(fixtureText, 'utf8'),
      canonicalization:
        'SHA-256 of the recursively key-sorted JSON fixture, with the Fixture SHA-256 sentence removed from source notes.',
    },
    normalization: {
      lines: 'railway ways with railway in subway|rail|light_rail|monorail|tram, clipped to the bbox, parts under 3 m dropped',
      shafts: 'railway=ventilation_shaft ways with a full-inside flag',
      stations: `nodes with railway=station|halt and station=subway within ${STATION_PAD_M} m of the bbox; distance to the bbox in EPSG:32647 local metres`,
      projection: 'proj4 EPSG:4326 to EPSG:32647, origin-relative local metres',
      ...stats,
    },
    warnings,
  };
  atomicWrite(FIXTURE_OUT, fixtureText);
  atomicWrite(SOURCE_OUT_ROOT, `${JSON.stringify(metadata, null, 2)}\n`);
  if (SITE.default) {
    updateRootNotice(noticeSection(metadata));
  } else {
    atomicWrite(
      resolve(ROOT, `data/sites/${SITE.slug}/constraints-source.json`),
      `${JSON.stringify(metadata, null, 2)}\n`,
    );
  }
  return metadata;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (args.refresh && args.cache) {
    throw new Error('--cache cannot be used with --refresh');
  }
  configureSite(getSiteConfig(args.site));
  let sourceConfig;
  if (args.refresh) {
    sourceConfig = await fetchOverpass();
  } else {
    sourceConfig = readCached(args.cache ?? CACHE_PATH);
  }
  const result = buildConstraints(sourceConfig);
  const metadata = writeOutputs(result, sourceConfig);
  process.stdout.write(
    [
      `Rail constraints: ${SITE.name}, ${SITE.district} (${SITE.slug})`,
      `Endpoint: ${sourceConfig.endpoint}`,
      `OSM timestamp: ${sourceConfig.osmTimestamp}`,
      `Retrieved: ${sourceConfig.retrievedAt}`,
      `Query SHA-256: ${result.querySha256}`,
      `Fixture SHA-256: ${metadata.fixture.sha256}`,
      `Lines: ${result.counts.lines} (${result.counts.linesMetres} m inside bbox)`,
      `Ventilation shafts: ${result.counts.shafts}`,
      `Stations: ${result.counts.stations} (${result.counts.stationsInside} inside bbox, ${result.counts.stationsOutside} within ${STATION_PAD_M} m)`,
      `Wrote: packages/data/src/constraints-rail.json`,
      `Wrote: data/constraints-source.json`,
      ...(SITE.default ? ['Updated: data/NOTICE.md rail supplement'] : []),
      ...result.warnings.slice(0, 12).map((warning) => `Note: ${warning}`),
    ].join('\n') + '\n',
  );
}

main().catch((error) => {
  process.stderr.write(`${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
});
