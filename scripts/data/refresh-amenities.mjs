#!/usr/bin/env node
/**
 * Refresh one SiteLens neighbourhood amenity layer from OpenStreetMap.
 *
 * The layer is what an ordinary person checks before buying or building: how
 * far the metro is, whether there is a park, a school, a hospital, a market.
 * It is a bounded Overpass extract of mapped points, cached like the context
 * layer. Default mode reads the cached Overpass response and rewrites the
 * fixture from it. Network access happens only with --refresh. The application
 * never calls this script at startup.
 *
 * Usage:
 *   node scripts/data/refresh-amenities.mjs --refresh
 *   node scripts/data/refresh-amenities.mjs --site ari
 *   node scripts/data/refresh-amenities.mjs --site bang-rak --refresh
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SITE_SLUG, getSiteConfig } from './sites.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const CACHE_DIR = resolve(ROOT, 'data/cache');
const FIXTURE_OUT_ROOT = resolve(ROOT, 'data');
const SITE_META_DIR_ROOT = resolve(ROOT, 'data/sites');
const NOTICE_OUT_ROOT = resolve(ROOT, 'data/NOTICE.md');

const OSM_BASE_URL = 'https://www.openstreetmap.org';
const ODBL_URL = 'https://opendatacommons.org/licenses/odbl/1-0/';
const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const OSM_ATTRIBUTION_GUIDELINES =
  'https://osmfoundation.org/wiki/Licence/Attribution_Guidelines';
const USER_AGENT = 'SiteLens/0.1 (OpenStreetMap ODbL amenity ingestion)';

/*
 * Category order is the query order, not the display order. Classification
 * below follows the same order, so an element that could be two things (a
 * bus terminal mapped with public_transport=station) lands in one category
 * deterministically.
 */
const PARK_LEISURE = new Set([
  'park',
  'garden',
  'playground',
  'pitch',
  'recreation_ground',
  'dog_park',
  'nature_reserve',
]);
const PARK_LANDUSE = new Set([
  'grass',
  'forest',
  'meadow',
  'village_green',
  'allotments',
  'recreation_ground',
]);
const CATEGORIES = [
  'transit',
  'bus',
  'park',
  'university',
  'school',
  'health',
  'market',
  'food',
  'worship',
];
/* Arrival in the empty-state word list explains why a category could be 0. */
const CATEGORY_TITLE = {
  transit: 'Nearest BTS / MRT station',
  bus: 'Bus stops',
  park: 'Parks and green space',
  school: 'Schools',
  university: 'Universities',
  health: 'Hospitals and clinics',
  market: 'Markets',
  food: 'Supermarkets and convenience stores',
  worship: 'Places of worship',
};

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

let SITE;
let BBOX;
let OVERPASS_QUERY;
let QUERY_SHA256;
let CACHE_KEY;
let CACHE_PATH;
let CACHE_META_PATH;
let FIXTURE_OUT;
let SOURCE_META_OUT;

/*
 * Amenities are searched wider than the study area, by roughly 1.2 km.
 *
 * The site bbox is the right scope for context buildings and roads, because
 * those are what the study stands among. It is the wrong scope for "the
 * nearest station", because the nearest station is frequently outside it. On
 * the Silom bbox it cut off at longitude 100.5331, which excludes both Sala
 * Daeng BTS and Si Lom MRT, the two stations anyone on Silom Road actually
 * uses. The panel then reported Sam Yan, 660 m away, as the nearest station,
 * which is a confidently wrong answer to the question a buyer is asking.
 */
const SEARCH_MARGIN_DEG = 0.0115;

function configureSite(site) {
  SITE = site;
  BBOX = [
    site.bbox[0] - SEARCH_MARGIN_DEG,
    site.bbox[1] - SEARCH_MARGIN_DEG,
    site.bbox[2] + SEARCH_MARGIN_DEG,
    site.bbox[3] + SEARCH_MARGIN_DEG,
  ];
  OVERPASS_QUERY = buildQuery(BBOX);
  QUERY_SHA256 = createHash('sha256').update(OVERPASS_QUERY, 'utf8').digest('hex');
  CACHE_KEY = QUERY_SHA256.slice(0, 16);
  CACHE_PATH = resolve(CACHE_DIR, `amenities-overpass-${CACHE_KEY}.json`);
  CACHE_META_PATH = `${CACHE_PATH}.meta.json`;
  FIXTURE_OUT = resolve(FIXTURE_OUT_ROOT, `amenities-${site.slug}.json`);
  SOURCE_META_OUT = resolve(SITE_META_DIR_ROOT, `${site.slug}/amenities-source.json`);
}

function buildQuery(bbox) {
  const value = (number) => number.toFixed(4);
  return `[out:json][timeout:180];
(
  node["railway"~"^(station|halt)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  way["railway"~"^(station|halt)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  relation["railway"~"^(station|halt)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["public_transport"="station"]["station"~"^(subway|monorail|light_rail)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["amenity"="bus_station"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["highway"="bus_stop"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["public_transport"="platform"]["bus"="yes"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["leisure"~"^(park|garden|playground|pitch|recreation_ground|dog_park|nature_reserve)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["landuse"~"^(grass|forest|meadow|village_green|allotments|recreation_ground)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["amenity"~"^(school|kindergarten|college|university)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["building"~"^(school|university|college|kindergarten)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["amenity"~"^(hospital|clinic|doctors)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["amenity"~"^(marketplace|market)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["shop"~"^(supermarket|convenience)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
  nwr["amenity"~"^(place_of_worship|monastery)$"](${value(bbox[1])},${value(bbox[0])},${value(bbox[3])},${value(bbox[2])});
);
out center meta;`;
}

const round7 = (value) => Math.round(value * 1e7) / 1e7;

function usage() {
  return `Usage:
  node scripts/data/refresh-amenities.mjs [--site ${DEFAULT_SITE_SLUG}] [--refresh]
  node scripts/data/refresh-amenities.mjs --site ari [--cache path]

Options:
  --site <slug>   Site configuration: bang-rak (default) or ari.
  --refresh       Fetch a new Overpass response. Without it, read the cache.
  --cache <path>  Read a specific cached Overpass JSON response.
  --help          Show this message.

Network is used only with --refresh. A failed refresh writes no fixture.
Every site writes data/amenities-<slug>.json and
data/sites/<slug>/amenities-source.json. The default site also keeps the
neighbourhood section of data/NOTICE.md current.`;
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

/*
 * The same reachability ladder as the context refresh: the working mirror
 * first, then the official endpoint, then one more mirror. Overpass answers
 * 502/504 regularly; a failed attempt moves to the next endpoint, and only
 * the last failure becomes an error. A failed refresh writes no fixture.
 */
async function fetchOverpass() {
  const failures = [];
  for (const endpoint of ENDPOINTS) {
    const startedAt = new Date();
    try {
      process.stderr.write(`Fetching ${SITE.name} amenities Overpass: ${endpoint}\n`);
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
    `Overpass refresh failed for ${SITE.name} amenities. No fixture was written.\n${failures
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
      `Cached response metadata does not match the current ${SITE.name} amenities query: ${cachePath}`,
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

function eastNorthOf(element) {
  if (element.type === 'node') {
    if (typeof element.lon === 'number' && typeof element.lat === 'number') {
      return [element.lon, element.lat];
    }
    return null;
  }
  const center = element.center;
  if (typeof center?.lon === 'number' && typeof center?.lat === 'number') {
    return [center.lon, center.lat];
  }
  return null;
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

function classify(tags) {
  const railway = tags.railway === 'station' || tags.railway === 'halt';
  const transitStation =
    tags.public_transport === 'station' &&
    /^(subway|monorail|light_rail)$/.test(tags.station ?? '');
  if (railway || transitStation) return 'transit';
  if (
    tags.highway === 'bus_stop' ||
    (tags.public_transport === 'platform' && tags.bus === 'yes') ||
    tags.amenity === 'bus_station'
  ) {
    return 'bus';
  }
  if (PARK_LEISURE.has(tags.leisure) || PARK_LANDUSE.has(tags.landuse)) return 'park';
  if (tags.amenity === 'university' || tags.building === 'university') return 'university';
  if (
    ['school', 'kindergarten', 'college'].includes(tags.amenity) ||
    ['school', 'kindergarten', 'college'].includes(tags.building)
  ) {
    return 'school';
  }
  if (['hospital', 'clinic', 'doctors'].includes(tags.amenity)) return 'health';
  if (tags.amenity === 'marketplace' || tags.amenity === 'market') return 'market';
  if (tags.shop === 'supermarket' || tags.shop === 'convenience') return 'food';
  if (tags.amenity === 'place_of_worship' || tags.amenity === 'monastery') return 'worship';
  return null;
}

/*
 * The source tag that decided the category. Keeping it lets a reader audit
 * why a record is in a category without reading the query.
 */
function sourceTag(category, tags) {
  switch (category) {
    case 'transit':
      return tags.railway === 'station' || tags.railway === 'halt'
        ? `railway=${tags.railway}`
        : 'public_transport=station';
    case 'bus':
      if (tags.amenity === 'bus_station') return 'amenity=bus_station';
      return tags.highway === 'bus_stop' ? 'highway=bus_stop' : 'public_transport=platform';
    case 'park':
      return tags.leisure ? `leisure=${tags.leisure}` : `landuse=${tags.landuse}`;
    case 'university':
      return tags.amenity === 'university' ? 'amenity=university' : 'building=university';
    case 'school':
      return tags.amenity ? `amenity=${tags.amenity}` : `building=${tags.building}`;
    case 'health':
      return `amenity=${tags.amenity}`;
    case 'market':
      return `amenity=${tags.amenity}`;
    case 'food':
      return `shop=${tags.shop}`;
    case 'worship':
      return `amenity=${tags.amenity}`;
    default:
      return null;
  }
}

/*
 * Unnamed records still need a name the panel can print. The generated kind
 * comes from the same tags that classified the record, so the label describes
 * what was mapped, never a guess about the place.
 */
function kindOf(category, tags) {
  switch (category) {
    case 'transit':
      return typeof tags.station === 'string' ? tags.station : tags.railway ?? 'station';
    case 'bus':
      return tags.amenity === 'bus_station' ? 'bus_station' : 'bus_stop';
    case 'park':
      return tags.leisure ?? tags.landuse;
    case 'university':
      return 'university';
    case 'school':
      return tags.amenity ?? 'school';
    case 'health':
      return tags.amenity;
    case 'market':
      return tags.amenity;
    case 'food':
      return tags.shop;
    case 'worship':
      return tags.amenity;
    default:
      return null;
  }
}

const KIND_WORD = {
  station: 'station',
  halt: 'halt',
  subway: 'metro station',
  monorail: 'monorail station',
  light_rail: 'light rail station',
  bus_station: 'bus terminal',
  bus_stop: 'bus stop',
  park: 'park',
  garden: 'garden',
  playground: 'playground',
  pitch: 'sports pitch',
  recreation_ground: 'recreation ground',
  dog_park: 'dog park',
  nature_reserve: 'nature reserve',
  grass: 'grass area',
  forest: 'wooded area',
  meadow: 'meadow',
  village_green: 'village green',
  allotments: 'allotment garden',
  university: 'university',
  school: 'school',
  kindergarten: 'kindergarten',
  college: 'college',
  hospital: 'hospital',
  clinic: 'clinic',
  doctors: 'clinic',
  marketplace: 'market',
  market: 'market',
  supermarket: 'supermarket',
  convenience: 'convenience store',
  place_of_worship: 'place of worship',
  monastery: 'monastery',
};

function displayName(tags, category) {
  const name = tags['name:en'] || tags.name || null;
  if (name) return { name, generated: false };
  const kind = kindOf(category, tags) ?? 'amenity';
  return { name: `Unnamed ${KIND_WORD[kind] ?? kind}`, generated: true };
}

function compareIds(a, b) {
  const order = { node: 0, way: 1, relation: 2 };
  const left = /^(node|way|relation)\/(\d+)/.exec(a.id);
  const right = /^(node|way|relation)\/(\d+)/.exec(b.id);
  if (left && right) {
    if (left[1] !== right[1]) return order[left[1]] - order[right[1]];
    const difference = Number(left[2]) - Number(right[2]);
    if (difference !== 0) return difference;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function buildLayer(source) {
  const elements = source.json.elements;
  const stats = {
    sourceElements: elements.length,
    excludedOutsideBbox: 0,
    excludedWithoutPoint: 0,
    excludedUnclassified: 0,
  };
  const perCategory = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
  const named = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
  const generated = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
  const warnings = [];

  const points = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const category = classify(tags);
    if (!category) {
      stats.excludedUnclassified += 1;
      continue;
    }
    const eastNorth = eastNorthOf(element);
    if (!eastNorth) {
      stats.excludedWithoutPoint += 1;
      warnings.push(`${element.type}/${element.id}: no mapped point; skipped`);
      continue;
    }
    const lonLat = [round7(eastNorth[0]), round7(eastNorth[1])];
    // `out center` reports a centre for a polygon whose edge crosses the box,
    // but a point outside the declared coverage is not part of this layer.
    if (!pointInBbox(lonLat)) {
      stats.excludedOutsideBbox += 1;
      warnings.push(`${element.type}/${element.id}: centre outside the declared bbox; skipped`);
      continue;
    }
    const label = displayName(tags, category);
    points.push({
      id: `${element.type}/${element.id}`,
      category,
      name: label.name,
      generated: label.generated,
      kind: kindOf(category, tags),
      sourceTag: sourceTag(category, tags),
      lonLat,
    });
    perCategory[category] += 1;
    if (label.generated) generated[category] += 1;
    else named[category] += 1;
  }
  points.sort(compareIds);

  for (const category of CATEGORIES) {
    if (perCategory[category] === 0) {
      warnings.push(
        `Category ${category} (${CATEGORY_TITLE[category]}) has nothing mapped in the declared bbox; the panel shows it as "None within the mapped area".`,
      );
    }
  }

  const sourceNote = [
    'OpenStreetMap neighbourhood amenity extract through the Overpass API.',
    `Site ${SITE.name}, ${SITE.district}; declared bbox only.`,
    `Endpoint ${source.endpoint}.`,
    `Query SHA-256 ${QUERY_SHA256}.`,
    `OSM base timestamp ${source.osmTimestamp}.`,
    `Retrieved ${source.retrievedAt}.`,
    `Ways and relations are reduced to their mapped centre point; the panel measures to that point.`,
    'A category with nothing mapped in the bbox is not evidence that the amenity is absent from the neighbourhood.',
    'License ODbL 1.0; attribution is required.',
  ].join(' ');

  const layer = {
    contextId: SITE.id,
    bbox: BBOX,
    points,
    sources: [
      {
        id: 'osm-overpass-amenities',
        title: `OpenStreetMap neighbourhood points around ${SITE.name}, ${SITE.district}`,
        url: SITE.osmUrl,
        publisher: 'OpenStreetMap contributors',
        license: 'ODbL 1.0',
        retrievedAt: source.retrievedAt,
        note: sourceNote,
      },
    ],
    attribution:
      '© OpenStreetMap contributors. Neighbourhood amenity points are available under the Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright. Mapped amenities are volunteer observations, not a facilities guarantee.',
    dataTimestamp: source.osmTimestamp,
  };
  return { layer, stats, perCategory, named, generated, warnings };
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

function fixtureHash(layer) {
  const copy = JSON.parse(JSON.stringify(layer));
  for (const source of copy.sources) {
    if (typeof source.note === 'string') source.note = stripFixtureChecksum(source.note);
  }
  return createHash('sha256').update(JSON.stringify(canonicalize(copy)), 'utf8').digest('hex');
}

function addFixtureChecksum(layer, hash) {
  const source = layer.sources.find((candidate) => candidate.id === 'osm-overpass-amenities');
  if (!source) throw new Error('Amenity source record is absent from the layer');
  source.note = `${source.note} Fixture SHA-256 ${hash}.`;
}

function noticeSection(layer, metadata) {
  const counts = CATEGORIES.map((category) => ({
    category,
    count: metadata.counts[category],
  }));
  const lines = [
    `## Neighbourhood amenity layer`,
    ``,
    `This layer is the neighbourhood points in \`${metadata.fixture.path}\`, imported`,
    `at build time by \`packages/data/src/amenities.ts\`. The application never`,
    `calls Overpass at runtime. The layer is a Derivative Database of`,
    `OpenStreetMap data under ODbL 1.0. Attribution:`,
    `© OpenStreetMap contributors.`,
    ``,
    `- Spatial coverage: west ${metadata.coverage.bbox[0]}, south ${metadata.coverage.bbox[1]}, east ${metadata.coverage.bbox[2]}, north ${metadata.coverage.bbox[3]} (EPSG:4326)`,
    `- Overpass endpoint: ${metadata.source.endpoint}`,
    `- OSM data timestamp: ${metadata.source.osmTimestamp}`,
    `- Retrieved: ${metadata.source.retrievedAt}`,
    `- Query SHA-256: ${metadata.source.querySha256}`,
    `- Raw response SHA-256: ${metadata.source.rawSha256}`,
    `- Fixture SHA-256: ${metadata.fixture.sha256}`,
    `- Records: ${metadata.counts.sourceElements} source elements; ${metadata.counts.total} emitted points`,
    ...counts.map(
      (entry) => `- ${CATEGORY_TITLE[entry.category]}: ${entry.count}`,
    ),
    `- Raw cache: ${metadata.source.rawCache}`,
    ``,
    `Method: one union query over the declared bbox with \`out center meta\`.`,
    `Ways and relations are reduced to their mapped centre point, and the panel`,
    `measures to that point. A point whose centre falls outside the declared bbox`,
    `is excluded. Names use \`name:en\` else \`name\`; an unnamed record carries a`,
    `generated "Unnamed <kind>" name. No geometry is invented. A category with`,
    `nothing mapped inside the bbox stays visible in the panel and reads "None`,
    `within the mapped area". Mapped amenities are volunteer observations, not a`,
    `facilities guarantee.`,
    ``,
    `This section is written by \`scripts/data/refresh-amenities.mjs\`. Running`,
    `\`refresh-context.mjs\` regenerates this file and drops the section; running`,
    `the amenities refresh (even from cache) restores it.`,
    ``,
  ];
  return lines.join('\n');
}

/*
 * The context refresh regenerates data/NOTICE.md from its own template and the
 * neighbourhod layer would silently fall out of the attribution file. Keeping
 * this section here and re-attaching it on every amenities run means whichever
 * script runs last, both layers stay named.
 */
function updateNotice(layer, metadata) {
  if (!SITE.default) return;
  const existing = readFileSync(NOTICE_OUT_ROOT, 'utf8');
  const start = existing.indexOf('## Neighbourhood amenity layer');
  let kept = existing;
  if (start !== -1) {
    const after = existing.indexOf('\n## ', start + 1);
    kept = existing.slice(0, start) + (after === -1 ? '' : existing.slice(after + 1));
  }
  const joined = `${kept.replace(/\n+$/, '\n')}\n${noticeSection(layer, metadata)}\n`;
  atomicWrite(NOTICE_OUT_ROOT, joined);
}

function writeOutputs(result, source) {
  const { layer, stats, perCategory, named, generated, warnings } = result;
  const sha256 = fixtureHash(layer);
  addFixtureChecksum(layer, sha256);
  const fixtureText = `${JSON.stringify(layer, null, 2)}\n`;
  const rawSha256 = createHash('sha256').update(source.body, 'utf8').digest('hex');
  const metadata = {
    schemaVersion: 1,
    site: { slug: SITE.slug, default: Boolean(SITE.default) },
    contextId: SITE.id,
    source: {
      id: 'osm-overpass-amenities',
      provider: 'OpenStreetMap',
      endpoint: source.endpoint,
      query: OVERPASS_QUERY,
      querySha256: QUERY_SHA256,
      rawSha256,
      retrievedAt: source.retrievedAt,
      osmTimestamp: source.osmTimestamp,
      license: 'ODbL 1.0',
      licenseUrl: ODBL_URL,
      copyrightUrl: OSM_COPYRIGHT_URL,
      attributionGuidelines: OSM_ATTRIBUTION_GUIDELINES,
      attribution: layer.attribution,
      rawCache: `${source.cachePath.replace(`${ROOT}/`, '')} (git-ignored)`,
    },
    coverage: {
      bbox: BBOX,
      bboxOrder: 'west, south, east, north',
    },
    counts: {
      total: layer.points.length,
      sourceElements: stats.sourceElements,
      excluded: stats,
      ...perCategory,
    },
    nameCoverage: { named, generated },
    fixture: {
      path: `data/amenities-${SITE.slug}.json`,
      sha256,
      bytes: Buffer.byteLength(fixtureText, 'utf8'),
      canonicalization:
        'SHA-256 of the recursively key-sorted fixture JSON, with the Fixture SHA-256 sentence removed from source notes.',
    },
    normalization: {
      version: '1-center-points',
      geometry: 'Points only. Ways and relations use their Overpass out-center point.',
      bboxFilter: 'A centre point outside the declared bbox is excluded.',
      names: "name:en else name, else a generated 'Unnamed <kind>' name from the classifying tag.",
      classification: {
        order: CATEGORIES,
        transit:
          'railway=station|halt, or public_transport=station with station=subway|monorail|light_rail',
        bus: 'highway=bus_stop, public_transport=platform with bus=yes, or amenity=bus_station',
        park: 'leisure in park|garden|playground|pitch|recreation_ground|dog_park|nature_reserve, or landuse in grass|forest|meadow|village_green|allotments|recreation_ground',
        school: 'amenity or building in school|kindergarten|college',
        university: 'amenity=university or building=university',
        health: 'amenity in hospital|clinic|doctors',
        market: 'amenity in marketplace|market',
        food: 'shop in supermarket|convenience',
        worship: 'amenity in place_of_worship|monastery',
        note: 'One category per record, first match in the listed order.',
      },
      walks: {
        method: 'Straight-line from the study polygon vertex mean to the mapped point, in EPSG:32647 local metres.',
        paceKmH: 4.8,
        note: 'Not a routed walk. The traveling pace is displayed in the panel.',
      },
    },
    warnings,
  };
  atomicWrite(FIXTURE_OUT, fixtureText);
  atomicWrite(SOURCE_META_OUT, `${JSON.stringify(metadata, null, 2)}\n`);
  updateNotice(layer, metadata);
  if (SITE.default) {
    process.stdout.write(`Wrote: data/NOTICE.md neighbourhood section\n`);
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
  let source;
  if (args.refresh) {
    source = await fetchOverpass();
  } else {
    source = readCached(args.cache ?? CACHE_PATH);
  }
  const result = buildLayer(source);
  const metadata = writeOutputs(result, source);
  const countLines = CATEGORIES.map(
    (category) =>
      `${CATEGORY_TITLE[category]}: ${result.perCategory[category]} (${result.named[category]} named, ${result.generated[category]} generated)`,
  );
  process.stdout.write(
    [
      `Amenities: ${SITE.name}, ${SITE.district} (${SITE.slug})`,
      `Endpoint: ${source.endpoint}`,
      `OSM timestamp: ${source.osmTimestamp}`,
      `Retrieved: ${source.retrievedAt}`,
      `Query SHA-256: ${QUERY_SHA256}`,
      `Fixture SHA-256: ${metadata.fixture.sha256}`,
      `Points: ${result.layer.points.length}`,
      ...countLines,
      `Wrote: data/amenities-${SITE.slug}.json`,
      `Wrote: data/sites/${SITE.slug}/amenities-source.json`,
      ...result.warnings.slice(0, 12).map((warning) => `Note: ${warning}`),
    ].join('\n') + '\n',
  );
}

main().catch((error) => {
  process.stderr.write(`${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
});
