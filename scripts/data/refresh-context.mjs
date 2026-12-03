#!/usr/bin/env node
/**
 * Refresh one SiteLens open-data context from OpenStreetMap.
 *
 * Default mode reads the cached Overpass response. Network access happens only
 * with --refresh. The application never calls this script at startup.
 *
 * Usage:
 *   node scripts/data/refresh-context.mjs --refresh
 *   node scripts/data/refresh-context.mjs --site ari
 *   node scripts/data/refresh-context.mjs --site bang-rak --refresh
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
const SITE_FIXTURE_DIR = resolve(ROOT, 'packages/data/src/sites');
const SOURCE_OUT_ROOT = resolve(ROOT, 'data/context-source.json');
const NOTICE_OUT_ROOT = resolve(ROOT, 'data/NOTICE.md');

const GEOGRAPHIC_CRS = 'EPSG:4326';
const PROJECTED_CRS = 'EPSG:32647';
const OSM_BASE_URL = 'https://www.openstreetmap.org';
const ODBL_URL = 'https://opendatacommons.org/licenses/odbl/1-0/';
const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const OSM_ATTRIBUTION_GUIDELINES =
  'https://osmfoundation.org/wiki/Licence/Attribution_Guidelines';
const USER_AGENT = 'SiteLens/0.1 (OpenStreetMap ODbL context ingestion)';
const ROAD_HIGHWAYS = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'service',
]);
const ROAD_WIDTH_DEFAULT_M = {
  motorway: 30,
  trunk: 28,
  primary: 24,
  secondary: 18,
  tertiary: 16,
  unclassified: 10,
  residential: 7,
  living_street: 6,
  service: 4.5,
};
const BUILDING_HEIGHT_DEFAULT_M = {
  house: 6,
  detached: 6,
  semidetached_house: 6,
  terrace: 7,
  bungalow: 4,
  apartments: 18,
  dormitory: 15,
  residential: 12,
  hotel: 15,
  office: 15,
  commercial: 10,
  retail: 6,
  school: 10,
  university: 12,
  kindergarten: 5,
  hospital: 15,
  civic: 10,
  government: 10,
  industrial: 8,
  warehouse: 8,
  garage: 3,
  carport: 3,
  roof: 4,
  shed: 3,
  hut: 3,
  service: 4,
};
/**
 * OSM landuse values to the coarse classes the product shows. Anything absent
 * is classified `other` rather than guessed into a class, and land carrying no
 * landuse tag never enters the layer at all: unmapped is not a use.
 */
const LAND_USE_CLASS = {
  residential: 'residential',
  commercial: 'commercial',
  retail: 'retail',
  industrial: 'industrial',
  warehouse: 'industrial',
  railway: 'industrial',
  education: 'civic',
  religious: 'civic',
  cemetery: 'civic',
  institutional: 'civic',
  military: 'civic',
  grass: 'green',
  forest: 'green',
  meadow: 'green',
  recreation_ground: 'green',
  village_green: 'green',
  allotments: 'green',
  farmland: 'green',
};

const PRESET_START_FRACTIONS = [0.05, 0.36, 0.76];
const PRESET_GAP_M = 2;
const PRESET_EDGE_MARGIN_M = 1;

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

let SITE;
let BBOX;
let CENTER;
let ORIGIN_UTM;
let OVERPASS_QUERY;
let QUERY_SHA256;
let CACHE_KEY;
let CACHE_PATH;
let CACHE_META_PATH;
let FIXTURE_OUT;
let SOURCE_OUT;
let NOTICE_OUT;

function configureSite(site) {
  SITE = site;
  BBOX = site.bbox;
  CENTER = site.center;
  ORIGIN_UTM = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, CENTER);
  OVERPASS_QUERY = buildQuery(BBOX);
  QUERY_SHA256 = createHash('sha256').update(OVERPASS_QUERY, 'utf8').digest('hex');
  CACHE_KEY = QUERY_SHA256.slice(0, 16);
  CACHE_PATH = resolve(CACHE_DIR, `overpass-${CACHE_KEY}.json`);
  CACHE_META_PATH = `${CACHE_PATH}.meta.json`;
  FIXTURE_OUT = resolve(SITE_FIXTURE_DIR, `${site.slug}.json`);
  SOURCE_OUT = resolve(ROOT, `data/sites/${site.slug}/context-source.json`);
  NOTICE_OUT = resolve(ROOT, `data/sites/${site.slug}/NOTICE.md`);
}

function buildQuery(bbox) {
  const value = (number) => number.toFixed(4);
  return `[out:json][timeout:180];
(
  way["building"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  relation["building"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  way["landuse"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  relation["landuse"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
);
out meta geom;`;
}

const project = (lonLat) => {
  const [easting, northing] = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS, [lonLat[0], lonLat[1]]);
  return [easting - ORIGIN_UTM[0], northing - ORIGIN_UTM[1]];
};
const unproject = ([x, y]) =>
  proj4(PROJECTED_CRS, GEOGRAPHIC_CRS, [ORIGIN_UTM[0] + x, ORIGIN_UTM[1] + y]);

const round7 = (value) => Math.round(value * 1e7) / 1e7;
const round1 = (value) => Math.round(value * 10) / 10;
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const samePoint7 = (a, b) => round7(a[0]) === round7(b[0]) && round7(a[1]) === round7(b[1]);
const lonLat = (point) => [round7(point[0]), round7(point[1])];

function usage() {
  return `Usage:
  node scripts/data/refresh-context.mjs [--site ${DEFAULT_SITE_SLUG}] [--refresh]
  node scripts/data/refresh-context.mjs --site ari [--cache path]

Options:
  --site <slug>   Site configuration: bang-rak (default) or ari.
  --refresh       Fetch a new Overpass response. Without it, read the cache.
  --cache <path>  Read a specific cached Overpass JSON response.
  --help          Show this message.

Network is used only with --refresh. A failed refresh writes no context file.
Every site writes packages/data/src/sites/<slug>.json and
data/sites/<slug>/ metadata.`;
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
      process.stderr.write(`Fetching ${SITE.name} Overpass: ${endpoint}\n`);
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
      if (!Array.isArray(json?.elements) || json.elements.length === 0) {
        failures.push(`${endpoint}: response has no OSM elements`);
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
    `Overpass refresh failed for ${SITE.name}. No context file was written.\n${failures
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
  if (!Array.isArray(json?.elements) || json.elements.length === 0) {
    throw new Error(`Cached response has no OSM elements: ${cachePath}`);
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
  if (output.length > 1 && samePoint(output[0], output[output.length - 1])) output.pop();
  return output;
}

function isClosed(points) {
  return points.length > 2 && samePoint7(points[0], points[points.length - 1]);
}

function openRing(points) {
  const ring = normalizeRing(points);
  return ring.length >= 3 ? ring : [];
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function orientation(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
      ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  return false;
}

function ringIsSimple(ring) {
  if (ring.length < 3) return false;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    for (let j = i + 1; j < ring.length; j += 1) {
      if (Math.abs(i - j) <= 1) continue;
      if (i === 0 && j === ring.length - 1) continue;
      const c = ring[j];
      const d = ring[(j + 1) % ring.length];
      if (segmentsIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

function ringArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function toLocalRing(ring) {
  return ring.map((point) => project(point));
}

function orientRing(ring, counterClockwise) {
  const local = toLocalRing(ring);
  const area = ringArea(local);
  if ((counterClockwise && area < 0) || (!counterClockwise && area > 0)) {
    return [...ring].reverse();
  }
  return ring;
}

function ringIsUsable(ring) {
  if (ring.length < 3) return false;
  if (!ringIsSimple(ring)) return false;
  const local = toLocalRing(ring);
  return Math.abs(ringArea(local)) >= 4;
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

function ringInBbox(ring) {
  return ring.every(pointInBbox);
}

function assembleRings(members) {
  const rings = [];
  const pending = [];
  for (const member of members) {
    if (member.type !== 'way' || !Array.isArray(member.geometry)) continue;
    const raw = member.geometry.map((point) => [point.lon, point.lat]);
    const points = normalizeRing(raw);
    if (points.length < 2) continue;
    if (raw.length > 2 && samePoint7(raw[0], raw[raw.length - 1])) {
      if (points.length >= 3) rings.push(points);
    } else {
      pending.push({ ref: member.ref, points });
    }
  }
  while (pending.length) {
    const first = pending.shift();
    let chain = [...first.points];
    let guard = 0;
    while (!isClosed(chain) && guard < 500) {
      guard += 1;
      let joined = false;
      for (let i = 0; i < pending.length; i += 1) {
        const points = pending[i].points;
        const chainEnd = chain[chain.length - 1];
        const chainStart = chain[0];
        if (samePoint7(points[0], chainEnd)) {
          chain.push(...points.slice(1));
          pending.splice(i, 1);
          joined = true;
          break;
        }
        if (samePoint7(points[points.length - 1], chainEnd)) {
          chain.push(...points.slice(0, -1).reverse());
          pending.splice(i, 1);
          joined = true;
          break;
        }
        if (samePoint7(points[points.length - 1], chainStart)) {
          chain.unshift(...points.slice(0, -1));
          pending.splice(i, 1);
          joined = true;
          break;
        }
        if (samePoint7(points[0], chainStart)) {
          chain.unshift(...points.slice(1).reverse());
          pending.splice(i, 1);
          joined = true;
          break;
        }
      }
      if (!joined) return { rings, failed: true };
    }
    if (!isClosed(chain)) return { rings, failed: true };
    const ring = openRing(chain);
    if (ring.length >= 3) rings.push(ring);
    else return { rings, failed: true };
  }
  return { rings, failed: false };
}

function parsePositiveNumber(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim().replace(/\s*m$/i, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function buildingHeight(tags) {
  const sourceHeight = parsePositiveNumber(tags.height);
  if (sourceHeight !== null && sourceHeight >= 2 && sourceHeight <= 350) {
    return {
      heightM: round1(sourceHeight),
      evidence: 'verified',
      note: `height from OSM height tag ${round1(sourceHeight)} m; source-declared, not field-surveyed`,
      method: 'height-tag',
    };
  }
  const levels = parsePositiveNumber(tags['building:levels']);
  if (levels !== null && levels >= 1 && levels <= 120) {
    const heightM = round1(levels * 3);
    return {
      heightM,
      evidence: 'assumed',
      note: `height estimated as building:levels ${levels} x 3.0 m; no OSM height tag`,
      method: 'levels-x-3',
    };
  }
  const type = typeof tags.building === 'string' ? tags.building : 'yes';
  const fallback = BUILDING_HEIGHT_DEFAULT_M[type] ?? 8;
  return {
    heightM: fallback,
    evidence: 'assumed',
    note: `height estimated from building category default ${fallback} m; no OSM height or levels tag`,
    method: 'category-default',
  };
}

function roadWidth(tags) {
  const width = parsePositiveNumber(tags.width);
  if (width !== null && width >= 2 && width <= 60) {
    return {
      widthM: round1(width),
      evidence: 'verified',
      note: `display width from OSM width tag ${round1(width)} m; not evidence of a legal reserve, not field-surveyed`,
      method: 'width-tag',
    };
  }
  const carriageway = parsePositiveNumber(tags['width:carriageway']);
  if (carriageway !== null && carriageway >= 2 && carriageway <= 60) {
    return {
      widthM: round1(carriageway),
      evidence: 'assumed',
      note: `width estimated from OSM width:carriageway ${round1(carriageway)} m; reserve may include footways and median`,
      method: 'carriageway-tag',
    };
  }
  const lanes = parsePositiveNumber(tags.lanes);
  if (lanes !== null && lanes >= 1 && lanes <= 16) {
    const widthM = round1(lanes * 3.5);
    return {
      widthM,
      evidence: 'assumed',
      note: `width estimated as lanes ${lanes} x 3.5 m; source width absent`,
      method: 'lanes-x-3.5',
    };
  }
  const highway = tags.highway;
  const fallback = ROAD_WIDTH_DEFAULT_M[highway] ?? 8;
  return {
    widthM: fallback,
    evidence: 'assumed',
    note: `width estimated from ${highway} class default ${fallback} m; no OSM width`,
    method: 'category-default',
  };
}

function displayName(tags) {
  return tags['name:en'] || tags.name || tags.ref || null;
}

function roadDisplayName(tags) {
  const name = displayName(tags);
  if (name) return { name, generated: false };
  return { name: `Unnamed ${tags.highway} road`, generated: true };
}

function roadGraphStats(roads) {
  const parent = new Map();
  const find = (key) => {
    let current = key;
    while (parent.get(current) !== current) {
      parent.set(current, parent.get(parent.get(current)));
      current = parent.get(current);
    }
    return current;
  };
  const union = (left, right) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parent.set(a, b);
  };
  let segments = 0;
  for (const road of roads) {
    for (const point of road.line) {
      const key = point.join(',');
      if (!parent.has(key)) parent.set(key, key);
    }
    for (let index = 0; index < road.line.length - 1; index += 1) {
      union(road.line[index].join(','), road.line[index + 1].join(','));
      segments += 1;
    }
  }
  const componentSizes = new Map();
  for (const key of parent.keys()) {
    const root = find(key);
    componentSizes.set(root, (componentSizes.get(root) ?? 0) + 1);
  }
  const componentRoads = new Map();
  for (const road of roads) {
    const root = find(road.line[0].join(','));
    componentRoads.set(root, (componentRoads.get(root) ?? 0) + 1);
  }
  return {
    nodes: parent.size,
    segments,
    components: componentSizes.size,
    largestComponentNodes: Math.max(0, ...componentSizes.values()),
    largestComponentRoads: Math.max(0, ...componentRoads.values()),
  };
}

function compareIds(a, b) {
  const pattern = /^(way|relation)\/(\d+)/;
  const left = pattern.exec(a.id);
  const right = pattern.exec(b.id);
  if (left && right) {
    if (left[1] !== right[1]) return left[1] < right[1] ? -1 : 1;
    const difference = Number(left[2]) - Number(right[2]);
    if (difference !== 0) return difference;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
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
    .filter((part) => {
      const local = part.map((point) => project(point));
      let length = 0;
      for (let i = 0; i < local.length - 1; i += 1) {
        length += Math.hypot(local[i + 1][0] - local[i][0], local[i + 1][1] - local[i][1]);
      }
      return length >= 3;
    });
}

function polygonsIntersect(left, right) {
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i];
    const b = left[(i + 1) % left.length];
    for (let j = 0; j < right.length; j += 1) {
      const c = right[j];
      const d = right[(j + 1) % right.length];
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return pointInRing(left[0], right) || pointInRing(right[0], left);
}

function signedDistanceToLine(point, a, unit) {
  return unit[0] * (point[1] - a[1]) - unit[1] * (point[0] - a[0]);
}

function compassSide(normal) {
  const degrees = (Math.atan2(normal[0], normal[1]) * 180) / Math.PI;
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return names[Math.round(((degrees + 360) % 360) / 45) % 8];
}

function lineHasPoint(line, point) {
  return line.some(([lon, lat]) => Math.abs(lon - point[0]) < 1e-9 && Math.abs(lat - point[1]) < 1e-9);
}

function hasSegment(line, a, b) {
  for (let index = 0; index < line.length - 1; index += 1) {
    const start = line[index];
    const end = line[index + 1];
    if (
      (Math.abs(start[0] - a[0]) < 1e-9 &&
        Math.abs(start[1] - a[1]) < 1e-9 &&
        Math.abs(end[0] - b[0]) < 1e-9 &&
        Math.abs(end[1] - b[1]) < 1e-9) ||
      (Math.abs(start[0] - b[0]) < 1e-9 &&
        Math.abs(start[1] - b[1]) < 1e-9 &&
        Math.abs(end[0] - a[0]) < 1e-9 &&
        Math.abs(end[1] - a[1]) < 1e-9)
    ) {
      return true;
    }
  }
  return false;
}

function featureCoverage(sourceBuildingWays, sourceRoadWays) {
  const withHeight = sourceBuildingWays.filter((way) => {
    const value = parsePositiveNumber(way.tags?.height);
    return value !== null && value >= 2 && value <= 350;
  }).length;
  const withLevels = sourceBuildingWays.filter((way) => {
    const value = parsePositiveNumber(way.tags?.['building:levels']);
    return value !== null && value >= 1 && value <= 120;
  }).length;
  const namedRoadWays = sourceRoadWays.filter((way) => displayName(way.tags ?? {})).length;
  const namedNonServiceRoadWays = sourceRoadWays.filter(
    (way) => displayName(way.tags ?? {}) && way.tags?.highway !== 'service',
  ).length;
  const percent = (part, total) => (total === 0 ? 0 : Math.round((part / total) * 1000) / 10);
  return {
    buildings: {
      sourceWays: sourceBuildingWays.length,
      withHeightTag: withHeight,
      withLevelsTag: withLevels,
      withHeightOrLevels: withHeight + withLevels,
      heightOrLevelsPercent: percent(withHeight + withLevels, sourceBuildingWays.length),
    },
    roads: {
      sourceWays: sourceRoadWays.length,
      namedWays: namedRoadWays,
      namedNonServiceWays: namedNonServiceRoadWays,
      namedPercent: percent(namedRoadWays, sourceRoadWays.length),
      namedNonServicePercent: percent(namedNonServiceRoadWays, sourceRoadWays.length),
    },
  };
}

function buildContext(source) {
  const elements = source.json.elements;
  const ways = elements.filter((element) => element.type === 'way');
  const relations = elements.filter((element) => element.type === 'relation');
  const sourceBuildingWays = ways.filter(
    (way) => way.tags?.building && way.tags.building !== 'no' && Array.isArray(way.geometry),
  );
  const sourceRoadWays = ways.filter(
    (way) => way.tags?.highway && ROAD_HIGHWAYS.has(way.tags.highway) && Array.isArray(way.geometry),
  );
  const sourceLandUseWays = ways.filter(
    (way) => way.tags?.landuse && Array.isArray(way.geometry),
  );
  const sourceLandUseRelations = relations.filter(
    (relation) =>
      relation.tags?.landuse &&
      relation.tags.type === 'multipolygon' &&
      Array.isArray(relation.members),
  );
  const sourceBuildingRelations = relations.filter(
    (relation) =>
      relation.tags?.building &&
      relation.tags.building !== 'no' &&
      relation.tags.type === 'multipolygon' &&
      Array.isArray(relation.members),
  );

  const warnings = [];
  const stats = {
    sourceElements: elements.length,
    sourceBuildingWays: sourceBuildingWays.length,
    sourceBuildingRelations: sourceBuildingRelations.length,
    sourceRoadWays: sourceRoadWays.length,
    sourceLandUseWays: sourceLandUseWays.length,
    sourceLandUseRelations: sourceLandUseRelations.length,
    buildingsExcludedOutsideBbox: 0,
    buildingsExcludedInvalid: 0,
    buildingsExcludedAsRelationMember: 0,
    relationsExcluded: 0,
    relationsExcludedInvalid: 0,
    relationsExcludedOutsideBbox: 0,
    relationsEmitted: 0,
    roadsExcludedShort: 0,
    landUseExcludedInvalid: 0,
    landUseExcludedBlanket: 0,
    landUseUnclassified: 0,
    heightFromTag: 0,
    heightFromLevels: 0,
    heightFromCategory: 0,
    widthFromTag: 0,
    widthFromCarriageway: 0,
    widthFromLanes: 0,
    widthFromCategory: 0,
  };
  const coverage = featureCoverage(sourceBuildingWays, sourceRoadWays);

  const buildings = [];
  const emittedRelationMemberWays = new Set();
  for (const relation of sourceBuildingRelations) {
    const outerAssembly = assembleRings(relation.members.filter((member) => member.role === 'outer'));
    const innerAssembly = assembleRings(relation.members.filter((member) => member.role === 'inner'));
    if (outerAssembly.failed || innerAssembly.failed || outerAssembly.rings.length === 0) {
      stats.relationsExcluded += 1;
      warnings.push(`relation/${relation.id}: member rings did not assemble; relation skipped`);
      continue;
    }
    let emittedForRelation = false;
    let relationInvalid = false;
    for (let outerIndex = 0; outerIndex < outerAssembly.rings.length; outerIndex += 1) {
      const outer = orientRing(outerAssembly.rings[outerIndex], true);
      if (!ringInBbox(outer)) {
        stats.buildingsExcludedOutsideBbox += 1;
        continue;
      }
      if (!ringIsUsable(outer)) {
        stats.buildingsExcludedInvalid += 1;
        relationInvalid = true;
        warnings.push(`relation/${relation.id}: outer ring invalid; skipped`);
        continue;
      }
      const holes = [];
      for (const rawHole of innerAssembly.rings) {
        const hole = orientRing(rawHole, false);
        if (!pointInRing(hole[0], outer)) continue;
        if (!ringIsUsable(hole)) {
          warnings.push(`relation/${relation.id}: inner ring invalid; skipped`);
          continue;
        }
        holes.push(hole);
      }
      const height = buildingHeight(relation.tags);
      const id =
        outerAssembly.rings.length === 1
          ? `relation/${relation.id}`
          : `relation/${relation.id}/${outerIndex + 1}`;
      buildings.push({
        id,
        rings: [outer, ...holes],
        heightM: height.heightM,
        heightEvidence: height.evidence,
        ...(displayName(relation.tags) ? { name: displayName(relation.tags) } : {}),
        provenance: {
          sourceId: SITE.sourceId,
          method: 'osm',
          evidence: 'verified',
          note: `OSM multipolygon relation/${relation.id}; ${holes.length} hole(s); ${height.note}; footprint is not a cadastral parcel`,
        },
      });
      if (height.method === 'height-tag') stats.heightFromTag += 1;
      else if (height.method === 'levels-x-3') stats.heightFromLevels += 1;
      else stats.heightFromCategory += 1;
      emittedForRelation = true;
    }
    if (emittedForRelation) {
      stats.relationsEmitted += 1;
      for (const member of relation.members) {
        if (member.type === 'way') emittedRelationMemberWays.add(member.ref);
      }
    } else if (relationInvalid) {
      stats.relationsExcludedInvalid += 1;
    } else {
      stats.relationsExcludedOutsideBbox += 1;
    }
  }

  for (const way of sourceBuildingWays) {
    if (emittedRelationMemberWays.has(way.id)) {
      stats.buildingsExcludedAsRelationMember += 1;
      continue;
    }
    let ring = normalizeRing(way.geometry.map((point) => [point.lon, point.lat]));
    if (!ringInBbox(ring)) {
      stats.buildingsExcludedOutsideBbox += 1;
      continue;
    }
    ring = orientRing(ring, true);
    if (!ringIsUsable(ring)) {
      stats.buildingsExcludedInvalid += 1;
      warnings.push(`way/${way.id}: footprint invalid; skipped`);
      continue;
    }
    const height = buildingHeight(way.tags);
    buildings.push({
      id: `way/${way.id}`,
      rings: [ring],
      heightM: height.heightM,
      heightEvidence: height.evidence,
      ...(displayName(way.tags) ? { name: displayName(way.tags) } : {}),
      provenance: {
        sourceId: SITE.sourceId,
        method: 'osm',
        evidence: 'verified',
        note: `OSM way/${way.id} building footprint; ${height.note}; footprint is not a cadastral parcel`,
      },
    });
    if (height.method === 'height-tag') stats.heightFromTag += 1;
    else if (height.method === 'levels-x-3') stats.heightFromLevels += 1;
    else stats.heightFromCategory += 1;
  }

  buildings.sort(compareIds);

  const roads = [];
  for (const way of sourceRoadWays) {
    const parts = clipPolyline(way.geometry.map((point) => [point.lon, point.lat]));
    if (!parts.length) {
      stats.roadsExcludedShort += 1;
      continue;
    }
    const width = roadWidth(way.tags);
    const label = roadDisplayName(way.tags);
    for (let index = 0; index < parts.length; index += 1) {
      const line = parts[index];
      if (!ringInBbox(line)) {
        warnings.push(`way/${way.id}: road part left the bbox after clipping`);
        continue;
      }
      const id = parts.length === 1 ? `way/${way.id}` : `way/${way.id}/${index + 1}`;
      roads.push({
        id,
        line,
        highway: way.tags.highway,
        ...(typeof way.tags.access === 'string' ? { access: way.tags.access } : {}),
        widthM: width.widthM,
        widthEvidence: width.evidence,
        reserveWidthM: null,
        reserveEvidence: 'unknown',
        name: label.name,
        provenance: {
          sourceId: SITE.sourceId,
          method: 'osm',
          evidence: 'verified',
          note: `OSM way/${way.id} highway=${way.tags.highway}; ${width.note}${
            label.generated ? '; display name generated because OSM name is absent' : ''
          }; not a surveyed road reserve`,
        },
      });
      if (width.method === 'width-tag') stats.widthFromTag += 1;
      else if (width.method === 'carriageway-tag') stats.widthFromCarriageway += 1;
      else if (width.method === 'lanes-x-3.5') stats.widthFromLanes += 1;
      else stats.widthFromCategory += 1;
    }
  }
  roads.sort(compareIds);

  /*
   * Land use. Unlike a building footprint, a landuse polygon routinely extends
   * past the study bbox, so a polygon is retained when any vertex falls inside
   * rather than only when it fits entirely. Geometry therefore may reach beyond
   * the declared coverage and the renderer clips it.
   *
   * Land with no landuse tag never enters this layer. Unmapped is not a use,
   * and defaulting it to anything would invent evidence.
   */
  const landUse = [];
  /*
   * A landuse polygon covering the whole study area cannot distinguish one part
   * of it from another, so it carries no plot-level information and is excluded.
   * OSM blankets Bang Rak with a single 29 km2 landuse=residential relation,
   * 29 times the study area; drawing it in the same visual language as a parcel
   * would assert that every plot here is residential.
   */
  const bboxAreaM2 = Math.abs(
    (project([BBOX[2], BBOX[3]])[0] - project([BBOX[0], BBOX[1]])[0]) *
      (project([BBOX[2], BBOX[3]])[1] - project([BBOX[0], BBOX[1]])[1]),
  );
  const emitLandUse = (id, rings, tags) => {
    const outerLocal = rings[0].map((point) => project(point));
    if (Math.abs(ringArea(outerLocal)) >= bboxAreaM2) {
      stats.landUseExcludedBlanket += 1;
      warnings.push(
        `${id}: landuse=${tags.landuse} spans the whole study area; excluded as a district blanket, not plot-level land use.`,
      );
      return;
    }
    const sourceTag = String(tags.landuse);
    const landUseClass = LAND_USE_CLASS[sourceTag] ?? 'other';
    if (landUseClass === 'other') stats.landUseUnclassified += 1;
    landUse.push({
      id,
      rings,
      class: landUseClass,
      sourceTag,
      ...(displayName(tags) ? { name: displayName(tags) } : {}),
      provenance: {
        sourceId: SITE.sourceId,
        method: 'osm',
        evidence: 'verified',
        note: `OSM landuse=${sourceTag}, classified as ${landUseClass}. Mapped land use contributed by volunteers; it is not a zoning determination, not a legal use permission, and not a survey. The polygon may extend beyond the study bbox.`,
      },
    });
  };
  for (const way of sourceLandUseWays) {
    const ring = orientRing(normalizeRing(way.geometry.map((point) => [point.lon, point.lat])), true);
    if (!ring.some(pointInBbox)) continue;
    if (!ringIsUsable(ring)) {
      stats.landUseExcludedInvalid += 1;
      warnings.push(`way/${way.id}: landuse ring invalid; skipped`);
      continue;
    }
    emitLandUse(`way/${way.id}`, [ring], way.tags);
  }
  for (const relation of sourceLandUseRelations) {
    const outerAssembly = assembleRings(relation.members.filter((member) => member.role === 'outer'));
    const innerAssembly = assembleRings(relation.members.filter((member) => member.role === 'inner'));
    if (outerAssembly.failed || outerAssembly.rings.length === 0) {
      stats.landUseExcludedInvalid += 1;
      warnings.push(`relation/${relation.id}: landuse rings did not assemble; skipped`);
      continue;
    }
    for (let index = 0; index < outerAssembly.rings.length; index += 1) {
      const outer = orientRing(outerAssembly.rings[index], true);
      if (!outer.some(pointInBbox) || !ringIsUsable(outer)) continue;
      const holes = innerAssembly.rings
        .map((hole) => orientRing(hole, false))
        .filter((hole) => ringIsUsable(hole) && pointInRing(hole[0], outer));
      const id = outerAssembly.rings.length === 1
        ? `relation/${relation.id}`
        : `relation/${relation.id}/${index + 1}`;
      emitLandUse(id, [outer, ...holes], relation.tags);
    }
  }
  landUse.sort(compareIds);

  const presets = buildPresets(ways, roads, buildings, warnings);
  const buildingHoles = buildings.reduce((sum, building) => sum + building.rings.length - 1, 0);
  const counts = {
    buildings: buildings.length,
    buildingHoles,
    roads: roads.length,
    landUse: landUse.length,
    presets: presets.length,
  };

  const sourceNote = [
    'OpenStreetMap extract through the Overpass API.',
    `Site ${SITE.name}, ${SITE.district}.`,
    `Endpoint ${source.endpoint}.`,
    `Query SHA-256 ${QUERY_SHA256}.`,
    `OSM base timestamp ${source.osmTimestamp}.`,
    `Retrieved ${source.retrievedAt}.`,
    'Normalized to an open-ring fixture, clipped to the declared bbox, sorted by OSM type and numeric ID.',
    'Building heights and road widths are source values or modeled estimates, never survey results.',
    'License ODbL 1.0; attribution is required.',
  ].join(' ');

  const context = {
    id: SITE.id,
    name: SITE.name,
    district: SITE.district,
    origin: CENTER,
    bbox: BBOX,
    buildings,
    roads,
    landUse,
    presets,
    sources: [
      {
        id: SITE.sourceId,
        title: SITE.sourceTitle,
        url: SITE.osmUrl,
        publisher: 'OpenStreetMap contributors',
        license: 'ODbL 1.0',
        retrievedAt: source.retrievedAt,
        note: sourceNote,
      },
      {
        id: 'sitelens-synthetic-presets',
        title: 'SiteLens synthetic study boundaries',
        publisher: 'SiteLens',
        license: 'ODbL 1.0 (derived from OpenStreetMap road geometry)',
        retrievedAt: source.retrievedAt,
        note: `Synthetic study boundaries near OSM way/${SITE.targetRoadWayId}. They are not cadastral parcels, not zoning determinations, and not survey records. They may overlap existing mapped buildings because they represent hypothetical redevelopment.`,
      },
      {
        id: 'odbl-1.0',
        title: 'Open Data Commons Open Database License 1.0',
        url: ODBL_URL,
        publisher: 'Open Data Commons',
        license: 'ODbL 1.0',
        note: 'The OpenStreetMap extract is a Derivative Database. Distribution must keep ODbL 1.0, attribution, and share-alike terms.',
      },
    ],
    attribution:
      '© OpenStreetMap contributors. OSM building, road, and land-use data are available under the Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright. Mapped land use is volunteer-contributed and is not a zoning determination. Synthetic plot presets are SiteLens study boundaries, not cadastral parcels.',
    dataTimestamp: source.osmTimestamp,
  };

  return {
    context,
    counts,
    stats,
    coverage,
    warnings,
    querySha256: QUERY_SHA256,
    cachePath: source.cachePath,
    buildingHoles,
  };
}

function roadPartsForWay(roads, wayId) {
  return roads.filter(
    (road) => road.id === `way/${wayId}` || road.id.startsWith(`way/${wayId}/`),
  );
}

function candidatePairs(points) {
  const pairs = [];
  if (SITE.roadSelection === 'longest-edge') {
    for (let index = 0; index < points.length - 1; index += 1) pairs.push([index, index + 1]);
    return pairs;
  }
  for (let start = 0; start < points.length - 1; start += 1) {
    for (let end = start + 1; end < points.length; end += 1) pairs.push([start, end]);
  }
  return pairs;
}

function selectTargetSegment(ways, roads, warnings) {
  const roadWays = ways.filter(
    (way) => way.tags?.highway && ROAD_HIGHWAYS.has(way.tags.highway) && Array.isArray(way.geometry),
  );
  const target = roadWays.find((way) => way.id === SITE.targetRoadWayId);
  if (!target) {
    warnings.push(
      `Configured target road way/${SITE.targetRoadWayId} is absent from the response; selecting an actual named road instead.`,
    );
  }
  const pools = target ? [[target], roadWays.filter((way) => way.id !== target.id)] : [roadWays];
  for (let poolIndex = 0; poolIndex < pools.length; poolIndex += 1) {
    const found = [];
    for (const way of pools[poolIndex]) {
      const points = way.geometry.map((point) => [point.lon, point.lat]);
      const parts = roadPartsForWay(roads, way.id);
      if (!parts.length) continue;
      let deviationLimit = 0;
      for (const [startIndex, endIndex] of candidatePairs(points)) {
        const aLonLat = points[startIndex];
        const bLonLat = points[endIndex];
        if (!pointInBbox(aLonLat) || !pointInBbox(bLonLat)) continue;
        const a = project(aLonLat);
        const b = project(bLonLat);
        const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (chord < SITE.minTargetSegmentM) continue;
        if (SITE.roadSelection === 'straight-run') {
          const ux = (b[0] - a[0]) / chord;
          const uy = (b[1] - a[1]) / chord;
          let maxDeviation = 0;
          for (let index = startIndex + 1; index < endIndex; index += 1) {
            const point = project(points[index]);
            const dx = point[0] - a[0];
            const dy = point[1] - a[1];
            maxDeviation = Math.max(maxDeviation, Math.abs(-dx * uy + dy * ux));
          }
          if (maxDeviation > SITE.maxRoadDeviationM) continue;
          deviationLimit = Math.max(deviationLimit, maxDeviation);
        }
        const roundedA = lonLat(aLonLat);
        const roundedB = lonLat(bLonLat);
        const part = parts.find(
          (road) =>
            lineHasPoint(road.line, roundedA) &&
            lineHasPoint(road.line, roundedB) &&
            (SITE.roadSelection === 'longest-edge'
              ? hasSegment(road.line, roundedA, roundedB)
              : true),
        );
        if (!part) continue;
        const midpoint = project([(aLonLat[0] + bLonLat[0]) / 2, (aLonLat[1] + bLonLat[1]) / 2]);
        found.push({
          way,
          match: part,
          aLonLat: roundedA,
          bLonLat: roundedB,
          a,
          b,
          chord,
          deviation: deviationLimit,
          distanceToOrigin: Math.hypot(midpoint[0], midpoint[1]),
          isTarget: way === target,
        });
      }
    }
    if (!found.length) continue;
    const targetFound = found.filter((candidate) => candidate.isTarget);
    if (targetFound.length) {
      targetFound.sort((left, right) => right.chord - left.chord);
      return targetFound[0];
    }
    found.sort((left, right) => {
      const leftNamed = left.match.name.startsWith('Unnamed ') ? 1 : 0;
      const rightNamed = right.match.name.startsWith('Unnamed ') ? 1 : 0;
      if (leftNamed !== rightNamed) return leftNamed - rightNamed;
      if (left.distanceToOrigin !== right.distanceToOrigin) {
        return left.distanceToOrigin - right.distanceToOrigin;
      }
      return right.chord - left.chord;
    });
    if (poolIndex === 0 && target) {
      warnings.push(
        `Configured target road way/${SITE.targetRoadWayId} has no valid ${SITE.minTargetSegmentM} m segment; using actual road ${found[0].match.id} instead.`,
      );
    }
    return found[0];
  }
  throw new Error(
    `No actual ${SITE.minTargetSegmentM} m road segment inside the bbox has both endpoints on one normalized road.`,
  );
}

function buildPresets(ways, roads, buildings, warnings) {
  const selected = selectTargetSegment(ways, roads, warnings);
  const { a, b, aLonLat, bLonLat, match: matchingRoad } = selected;
  if (!pointInBbox(aLonLat) || !pointInBbox(bLonLat)) {
    throw new Error('Selected road endpoints are outside the declared bbox');
  }
  const segmentLength = selected.chord;
  const ux = (b[0] - a[0]) / segmentLength;
  const uy = (b[1] - a[1]) / segmentLength;
  const roadName = matchingRoad.name;
  const widthM = matchingRoad.widthM;
  const widthEvidence = matchingRoad.widthEvidence;
  const nearOffset = widthM / 2 + 3.5;
  const halfWidth = widthM / 2;

  const buildingLocals = buildings.map((building) => ({
    id: building.id,
    ring: building.rings[0].map((point) => project(point)),
  }));

  const placements = [
    {
      id: 'study-boundary',
      name: 'Study boundary',
      along: 60,
      depth: 45,
      start: Math.max(0, segmentLength * PRESET_START_FRACTIONS[0]),
      shape: 'rectangle',
    },
    {
      id: 'courtyard-study',
      name: 'Courtyard study',
      along: 60,
      depth: 50,
      start: Math.max(0, segmentLength * PRESET_START_FRACTIONS[1]),
      shape: 'courtyard',
    },
    {
      id: 'compact-site',
      name: 'Compact site',
      along: 36,
      depth: 32,
      start: Math.max(0, segmentLength * PRESET_START_FRACTIONS[2]),
      shape: 'rectangle',
    },
  ];

  const ordered = placements.every(
    (placement, index) =>
      placement.start + placement.along <= segmentLength - PRESET_EDGE_MARGIN_M &&
      (index === 0 ||
        placement.start >=
          placements[index - 1].start + placements[index - 1].along + PRESET_GAP_M),
  );
  if (!ordered) {
    let cursor = PRESET_EDGE_MARGIN_M;
    for (const placement of placements) {
      placement.start = cursor;
      cursor += placement.along + PRESET_GAP_M;
    }
    if (cursor - PRESET_GAP_M > segmentLength - PRESET_EDGE_MARGIN_M) {
      throw new Error(
        `The ${Math.round(segmentLength)} m road segment cannot hold the three study boundaries`,
      );
    }
    warnings.push(
      `Preset starts moved to fit the ${Math.round(segmentLength)} m selected road segment.`,
    );
  }

  const candidateSide = (sgn) => {
    const localNormal = [-uy * sgn, ux * sgn];
    let overlap = 0;
    for (const placement of placements) {
      const rect = localPreset(
        placement,
        placement.start,
        localNormal,
        nearOffset,
        a,
        ux,
        uy,
      );
      for (const building of buildingLocals) {
        if (polygonsIntersect(rect, building.ring)) overlap += 1;
      }
    }
    return overlap;
  };
  const sideScores = [candidateSide(1), candidateSide(-1)];
  // Fewest overlapping footprints wins. This preferred the side with more of
  // them, so every shipped example sat on top of as many existing buildings as
  // possible. Silom is dense enough that no side is clear, and a hypothetical
  // redevelopment plot genuinely does stand on existing buildings, but an
  // example should not seek out the worst case.
  const side = sideScores[0] <= sideScores[1] ? 1 : -1;
  const normal = [-uy * side, ux * side];
  const sideLabel = compassSide(normal);

  const presets = [];
  const presetLocals = [];
  for (const placement of placements) {
    if (placement.start + placement.along > segmentLength - 1) {
      throw new Error(
        `Preset ${placement.id} does not fit the ${round1(segmentLength)} m target road segment`,
      );
    }
    const local = localPreset(
      placement,
      placement.start,
      normal,
      nearOffset,
      a,
      ux,
      uy,
    );
    const ring = orientRing(
      local.map(([x, y]) => lonLat(unproject([x, y]))),
      true,
    );
    if (!ringInBbox(ring)) {
      throw new Error(`Preset ${placement.id} left the declared bbox`);
    }
    if (!ringIsUsable(ring)) {
      throw new Error(`Preset ${placement.id} is not a valid simple polygon`);
    }
    const distances = ring.map((point) => signedDistanceToLine(project(point), a, [ux, uy]));
    if (!distances.every((distance) => Math.sign(distance) === side && Math.abs(distance) > halfWidth)) {
      throw new Error(`Preset ${placement.id} is not entirely on one side of the road edge`);
    }
    for (const existing of presetLocals) {
      if (polygonsIntersect(local, existing)) {
        throw new Error(`Preset ${placement.id} overlaps another preset`);
      }
    }
    presetLocals.push(local);
    const overlapCount = buildingLocals.filter((building) => polygonsIntersect(local, building.ring)).length;
    const overlapText =
      overlapCount === 0
        ? 'It does not overlap any mapped OSM building footprint.'
        : `It overlaps ${overlapCount} mapped OSM building footprint(s); they are existing context, not part of the study boundary.`;
    presets.push({
      id: placement.id,
      name: placement.name,
      ring,
      road: {
        a: aLonLat,
        b: bLonLat,
        widthM,
        evidence: 'assumed',
        name: roadName,
      },
      provenance: {
        sourceId: 'sitelens-synthetic-presets',
        method: 'synthetic',
        evidence: 'assumed',
        note: `Synthetic ${placement.along} m by ${placement.depth} m study boundary on the ${sideLabel} side of ${roadName}. Not a cadastral parcel and not a zoning determination; it represents hypothetical redevelopment. ${overlapText} The ${widthM} m study reserve is an explicit illustrative assumption initialized from display width. OSM does not verify the legal reserve.`,
      },
    });
  }
  if (presets.length !== 3) warnings.push('Expected three presets');
  warnings.push(
    `Road segment ${matchingRoad.id} (${round1(segmentLength)} m, deviation ${round1(selected.deviation)} m); side scores +1=${sideScores[0]}, -1=${sideScores[1]}; chose ${sideLabel}.`,
  );
  return presets;
}

function localPreset(placement, start, normal, nearOffset, a, ux, uy) {
  const toWorld = ([alongCoord, depthCoord]) => [
    a[0] + ux * (start + alongCoord) + normal[0] * (nearOffset + depthCoord),
    a[1] + uy * (start + alongCoord) + normal[1] * (nearOffset + depthCoord),
  ];
  if (placement.shape === 'courtyard') {
    const half = placement.along / 2;
    const notchWidth = 24;
    const notchDepth = 28;
    return [
      [0, 0],
      [placement.along, 0],
      [placement.along, placement.depth],
      [half + notchWidth / 2, placement.depth],
      [half + notchWidth / 2, placement.depth - notchDepth],
      [half - notchWidth / 2, placement.depth - notchDepth],
      [half - notchWidth / 2, placement.depth],
      [0, placement.depth],
    ].map(toWorld);
  }
  return [
    [0, 0],
    [placement.along, 0],
    [placement.along, placement.depth],
    [0, placement.depth],
  ].map(toWorld);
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

function fixtureHash(context) {
  const copy = JSON.parse(JSON.stringify(context));
  for (const source of copy.sources) {
    if (typeof source.note === 'string') source.note = stripFixtureChecksum(source.note);
  }
  return createHash('sha256').update(JSON.stringify(canonicalize(copy)), 'utf8').digest('hex');
}

function addFixtureChecksum(context, hash) {
  const source = context.sources.find((candidate) => candidate.id === SITE.sourceId);
  if (!source) throw new Error(`Source ${SITE.sourceId} is absent from the context`);
  source.note = `${source.note} Fixture SHA-256 ${hash}.`;
}

function writeOutputs(result, source) {
  const { context, counts, stats, coverage, warnings, querySha256 } = result;
  const sha256 = fixtureHash(context);
  addFixtureChecksum(context, sha256);
  const rawSha256 = createHash('sha256').update(source.body, 'utf8').digest('hex');
  const fixtureText = `${JSON.stringify(context, null, 2)}\n`;
  const sourceMetadata = {
    schemaVersion: 2,
    site: {
      slug: SITE.slug,
      default: Boolean(SITE.default),
      contextNote: SITE.contextNote,
    },
    contextId: SITE.id,
    source: {
      id: SITE.sourceId,
      provider: 'OpenStreetMap',
      endpoint: source.endpoint,
      query: OVERPASS_QUERY,
      querySha256,
      rawSha256,
      retrievedAt: source.retrievedAt,
      osmTimestamp: source.osmTimestamp,
      license: 'ODbL 1.0',
      licenseUrl: ODBL_URL,
      copyrightUrl: OSM_COPYRIGHT_URL,
      attributionGuidelines: OSM_ATTRIBUTION_GUIDELINES,
      attribution: context.attribution,
      rawCache: `${source.cachePath.replace(`${ROOT}/`, '')} (git-ignored)`,
    },
    coverage: {
      center: CENTER,
      halfContextM: SITE.halfContextM,
      bbox: BBOX,
      bboxOrder: 'west, south, east, north',
      featureCoverage: coverage,
    },
    counts,
    fixture: {
      path: `packages/data/src/sites/${SITE.slug}.json`,
      sha256,
      bytes: Buffer.byteLength(fixtureText, 'utf8'),
      canonicalization:
        'SHA-256 of the recursively key-sorted JSON fixture, with the Fixture SHA-256 sentence removed from source notes.',
    },
    roadGraph: roadGraphStats(context.roads),
    normalization: {
      version: '2-display-width-separate-reserve',
      ...stats,
      presetBuildingOverlaps: context.presets.map((preset) => {
        const match = /overlaps (\d+) mapped/.exec(preset.provenance.note);
        return { id: preset.id, buildings: match ? Number(match[1]) : 0 };
      }),
      rings: 'open (first vertex is not repeated)',
      winding: 'outer counter-clockwise, holes clockwise, in EPSG:32647 local metres',
      sorting: 'OSM type and numeric ID, then suffix',
      heights: 'OSM height tag; else building:levels x 3.0 m; else category default',
      widths: 'Display width only: OSM width tag; else width:carriageway; else lanes x 3.5 m; else category default. Legal reserve width remains unknown.',
      projection: 'proj4 EPSG:4326 to EPSG:32647, origin-relative local metres',
      targetRoad: {
        configuredWayId: SITE.targetRoadWayId,
        selection: SITE.roadSelection,
        minSegmentM: SITE.minTargetSegmentM,
        maxDeviationM: SITE.maxRoadDeviationM,
      },
    },
    warnings,
  };
  atomicWrite(FIXTURE_OUT, fixtureText);
  atomicWrite(SOURCE_OUT, `${JSON.stringify(sourceMetadata, null, 2)}\n`);
  atomicWrite(NOTICE_OUT, noticeText(context, sourceMetadata));
  if (SITE.default) {
    atomicWrite(SOURCE_OUT_ROOT, `${JSON.stringify(sourceMetadata, null, 2)}\n`);
    atomicWrite(NOTICE_OUT_ROOT, noticeText(context, sourceMetadata));
  }
  return sourceMetadata;
}

function noticeText(context, metadata) {
  const fixturePaths = [
    `packages/data/src/sites/${SITE.slug}.json`,
  ].join(' and ');
  return `# OpenStreetMap data notice: ${context.name}

This notice applies to ${fixturePaths} and the normalized OpenStreetMap
records in this repository.

## Source and license

- Source: OpenStreetMap contributors, ${OSM_BASE_URL}
- License: Open Data Commons Open Database License (ODbL) 1.0
- License text: ${ODBL_URL}
- Copyright and attribution: ${OSM_COPYRIGHT_URL}
- Attribution: © OpenStreetMap contributors

The context fixture is a Derivative Database of OpenStreetMap data. Distribution
must keep the ODbL 1.0 terms, attribution, and share-alike terms. A Produced Work
can use another license only when it follows the ODbL attribution conditions.
The normalized fixture is the machine-readable Derivative Database. The refresh
script documents the alterations. ODbL section 4.6 applies.
This statement is not legal advice.

## Extract record

- Context: ${context.name}, ${context.district}
- Context ID: ${context.id}
- Spatial coverage: west ${metadata.coverage.bbox[0]}, south ${metadata.coverage.bbox[1]}, east ${metadata.coverage.bbox[2]}, north ${metadata.coverage.bbox[3]} (EPSG:4326)
- Approximate half-width: ${metadata.coverage.halfContextM} m
- Overpass endpoint: ${metadata.source.endpoint}
- OSM data timestamp: ${metadata.source.osmTimestamp}
- Retrieved: ${metadata.source.retrievedAt}
- Query SHA-256: ${metadata.source.querySha256}
- Raw response SHA-256: ${metadata.source.rawSha256}
- Fixture SHA-256: ${metadata.fixture.sha256}
- Buildings: ${metadata.counts.buildings}
- Building holes: ${metadata.counts.buildingHoles}
- Roads: ${metadata.counts.roads}
- Plot presets: ${metadata.counts.presets}
- Building height or level tags: ${metadata.coverage.featureCoverage.buildings.withHeightOrLevels} of ${metadata.coverage.featureCoverage.buildings.sourceWays} source building ways (${metadata.coverage.featureCoverage.buildings.heightOrLevelsPercent}%)
- Named road ways: ${metadata.coverage.featureCoverage.roads.namedWays} of ${metadata.coverage.featureCoverage.roads.sourceWays} (${metadata.coverage.featureCoverage.roads.namedPercent}%)
- Named non-service road ways: ${metadata.coverage.featureCoverage.roads.namedNonServiceWays} (${metadata.coverage.featureCoverage.roads.namedNonServicePercent}%)

The raw Overpass response cache path is ${metadata.source.rawCache}. The file
is not distributed in the repository.

## Changes to the source data

- Selected building ways, building multipolygon relations, selected drivable
  highway ways, and landuse ways and multipolygon relations in the declared
  bounding box.
- Classified each landuse value into a coarse class. Land carrying no landuse
  tag is absent from the layer; unmapped is not a use. A landuse polygon
  covering the whole study area is excluded as a district blanket because it
  carries no plot-level information.
- Joined relation member ways into open rings. Kept inner rings as holes.
- Clipped road lines to the bounding box and split disjoint parts.
- Sorted records by OSM type and numeric ID.
- Projected with proj4 from EPSG:4326 to EPSG:32647. Local metres use the
  declared origin. No area is calculated in degrees or Web Mercator.
- Estimated building heights where an OSM height tag is absent. The method is
  \`building:levels x 3.0 m\` or a category default. These values are not surveyed.
- Estimated road display widths where an OSM width tag is absent. The method is
  the \`width:carriageway\` tag, \`lanes x 3.5 m\`, or a highway class default.
  These values are not surveyed and are not legal reserve widths. Reserve evidence remains unknown.
- Generated three synthetic study boundaries near OSM way/${SITE.targetRoadWayId}. They are
  not cadastral parcels, not zoning determinations, and not survey records.

The full method is in \`docs/DATA.md\`.
`;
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
  let source;
  if (args.refresh) {
    source = await fetchOverpass();
  } else {
    source = readCached(args.cache ?? CACHE_PATH);
  }
  const result = buildContext(source);
  const metadata = writeOutputs(result, source);
  const verifiedHeights = result.context.buildings.filter(
    (building) => building.heightEvidence === 'verified',
  ).length;
  const assumedHeights = result.context.buildings.length - verifiedHeights;
  const verifiedWidths = result.context.roads.filter(
    (road) => road.widthEvidence === 'verified',
  ).length;
  const assumedWidths = result.context.roads.length - verifiedWidths;
  const namedRoads = result.context.roads.filter((road) => !road.name.startsWith('Unnamed ')).length;
  process.stdout.write(
    [
      `Context: ${result.context.name}, ${result.context.district} (${SITE.slug})`,
      `Endpoint: ${source.endpoint}`,
      `OSM timestamp: ${source.osmTimestamp}`,
      `Retrieved: ${source.retrievedAt}`,
      `Query SHA-256: ${result.querySha256}`,
      `Fixture SHA-256: ${metadata.fixture.sha256}`,
      `Buildings: ${result.counts.buildings} (${result.counts.buildingHoles} holes; ${verifiedHeights} verified height, ${assumedHeights} assumed height)`,
      `Roads: ${result.counts.roads} (${namedRoads} named; ${verifiedWidths} verified width, ${assumedWidths} assumed width)`,
      `Source coverage: ${result.coverage.buildings.withHeightOrLevels}/${result.coverage.buildings.sourceWays} building ways with height or levels; ${result.coverage.roads.namedNonServiceWays} named non-service road ways`,
      `Land use: ${result.counts.landUse} areas`,
      `Presets: ${result.counts.presets}`,
      `Wrote: packages/data/src/sites/${SITE.slug}.json`,
      `Wrote: data/sites/${SITE.slug}/context-source.json`,
      `Wrote: data/sites/${SITE.slug}/NOTICE.md`,
      ...result.warnings.slice(0, 12).map((warning) => `Note: ${warning}`),
    ].join('\n') + '\n',
  );
}

main().catch((error) => {
  process.stderr.write(`${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
});
