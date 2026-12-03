#!/usr/bin/env node
/**
 * Probe OpenStreetMap coverage to choose a study area on evidence.
 *
 * Two modes:
 *   --landmarks   Locate named anchor features and print their bounding boxes.
 *   --boxes       Count mapped features inside each candidate box.
 *
 * This is a selection aid. It writes no context fixture and is not part of the
 * build. Counts come from the Overpass `out count` form, so the response stays
 * small enough to be polite to shared infrastructure.
 */

const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const USER_AGENT = 'SiteLens/0.1 (OpenStreetMap ODbL study-area selection)';

/** Generous frame over Silom, Sathon, Bang Rak and the Lumphini edge. */
const FRAME = [13.7120, 100.5080, 13.7400, 100.5480];

const ANCHORS = [
  { key: 'silom', filter: 'way["highway"]["name:en"~"Si ?lom",i]' },
  { key: 'sathon', filter: 'way["highway"]["name:en"~"Sathon|Sathorn",i]' },
  { key: 'charoenKrung', filter: 'way["highway"]["name:en"~"Charoen Krung",i]' },
  { key: 'ramaIV', filter: 'way["highway"]["name:en"~"Rama IV|Rama 4",i]' },
  { key: 'surawong', filter: 'way["highway"]["name:en"~"Surawong|Surawongse",i]' },
  { key: 'narathiwat', filter: 'way["highway"]["name:en"~"Narathiwat|Naradhiwas",i]' },
  { key: 'lumphiniPark', filter: 'way["leisure"="park"]["name:en"~"Lumphini|Lumpini",i]' },
  { key: 'river', filter: 'way["waterway"="river"]' },
  { key: 'rail', filter: 'way["railway"~"^(light_rail|subway|rail)$"]' },
];

const DRIVABLE =
  '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)$';

/** Metrics counted per candidate box, in output order. */
const METRICS = [
  { key: 'buildings', filter: 'way["building"]' },
  { key: 'buildingsWithHeight', filter: 'way["building"]["height"]' },
  { key: 'buildingsWithLevels', filter: 'way["building"]["building:levels"]' },
  { key: 'buildingRelations', filter: 'relation["building"]["type"="multipolygon"]' },
  { key: 'drivableRoads', filter: `way["highway"~"${DRIVABLE}"]` },
  { key: 'namedDrivableRoads', filter: `way["highway"~"${DRIVABLE}"]["name"]` },
  { key: 'serviceRoads', filter: 'way["highway"="service"]' },
  { key: 'waterways', filter: 'way["waterway"]' },
  { key: 'railways', filter: 'way["railway"~"^(light_rail|subway|rail)$"]' },
  { key: 'parks', filter: 'way["leisure"="park"]' },
  { key: 'namedPois', filter: 'node["name"]["amenity"]' },
];

async function overpass(query) {
  const failures = [];
  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(120_000),
      });
      const body = await response.text();
      if (!response.ok) {
        failures.push(`${endpoint}: HTTP ${response.status}`);
        continue;
      }
      const json = JSON.parse(body);
      if (!Array.isArray(json?.elements)) {
        failures.push(`${endpoint}: no elements array`);
        continue;
      }
      return { json, endpoint };
    } catch (error) {
      failures.push(`${endpoint}: ${error?.message ?? String(error)}`);
    }
  }
  throw new Error(`Overpass probe failed.\n${failures.map((f) => `- ${f}`).join('\n')}`);
}

const bboxClause = ([south, west, north, east]) =>
  `(${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)})`;

async function landmarks() {
  const clause = bboxClause(FRAME);
  const query = `[out:json][timeout:120];\n${ANCHORS.map(
    (anchor) => `${anchor.filter}${clause};\nout bb tags;`,
  ).join('\n')}`;
  const { json, endpoint } = await overpass(query);
  const groups = new Map();
  for (const element of json.elements) {
    if (!element.bounds) continue;
    const tags = element.tags ?? {};
    const name = tags['name:en'] || tags.name || tags.railway || tags.waterway || 'unnamed';
    const anchor = ANCHORS.find((candidate) => {
      const pattern = /~"([^"]+)"/.exec(candidate.filter);
      if (pattern) return new RegExp(pattern[1], 'i').test(name);
      return false;
    });
    const key = anchor?.key ?? name;
    const current = groups.get(key) ?? {
      key,
      names: new Set(),
      ways: 0,
      south: 90,
      west: 180,
      north: -90,
      east: -180,
    };
    current.names.add(name);
    current.ways += 1;
    current.south = Math.min(current.south, element.bounds.minlat);
    current.west = Math.min(current.west, element.bounds.minlon);
    current.north = Math.max(current.north, element.bounds.maxlat);
    current.east = Math.max(current.east, element.bounds.maxlon);
    groups.set(key, current);
  }
  console.log(`endpoint: ${endpoint}`);
  console.log(`osm base: ${json.osm3s?.timestamp_osm_base ?? 'unknown'}\n`);
  for (const group of groups.values()) {
    const names = [...group.names].slice(0, 3).join(' / ');
    console.log(
      `${group.key.padEnd(14)} ways=${String(group.ways).padStart(4)}  ` +
        `lon ${group.west.toFixed(4)}..${group.east.toFixed(4)}  ` +
        `lat ${group.south.toFixed(4)}..${group.north.toFixed(4)}  ${names}`,
    );
  }
}

/** Metres per degree at this latitude, good enough for sizing a study box. */
function boxSizeM([south, west, north, east]) {
  const midLat = (south + north) / 2;
  const widthM = (east - west) * 111_320 * Math.cos((midLat * Math.PI) / 180);
  const heightM = (north - south) * 110_574;
  return { widthM, heightM, areaKm2: (widthM * heightM) / 1e6 };
}

async function boxes(candidates) {
  const rows = [];
  for (const candidate of candidates) {
    const clause = bboxClause(candidate.bbox);
    const query = `[out:json][timeout:120];\n${METRICS.map(
      (metric) => `${metric.filter}${clause};\nout count;`,
    ).join('\n')}`;
    const { json } = await overpass(query);
    const counts = json.elements
      .filter((element) => element.type === 'count')
      .map((element) => Number(element.tags?.total ?? 0));
    if (counts.length !== METRICS.length) {
      throw new Error(
        `${candidate.id}: expected ${METRICS.length} counts, received ${counts.length}`,
      );
    }
    const record = Object.fromEntries(METRICS.map((metric, index) => [metric.key, counts[index]]));
    const size = boxSizeM(candidate.bbox);
    const tagged = record.buildingsWithHeight + record.buildingsWithLevels;
    rows.push({
      id: candidate.id,
      label: candidate.label,
      ...size,
      ...record,
      heightCoveragePercent:
        record.buildings === 0 ? 0 : Math.round((tagged / record.buildings) * 1000) / 10,
      namedRoadPercent:
        record.drivableRoads === 0
          ? 0
          : Math.round((record.namedDrivableRoads / record.drivableRoads) * 1000) / 10,
      buildingsPerKm2: Math.round(record.buildings / size.areaKm2),
    });
    console.error(`probed ${candidate.id}`);
  }
  console.log(JSON.stringify(rows, null, 2));
}

/**
 * Anchors measured from OSM on 2026-12-03:
 *   Chao Phraya River  lon 100.4985..100.5128
 *   Charoen Krung Road lon 100.5112..100.5186
 *   Si Lom Road        lon 100.5027..100.5403 (including its sois)
 *   Surawong Road      lon 100.5162..100.5338
 *   Naradhiwas Road    lon 100.5260..100.5389
 *   Lumphini Park      lon 100.5376..100.5457, lat 13.7267..13.7342
 * The corridor between river and park is roughly 2.8 km.
 */
const CANDIDATES = [
  {
    id: 'A-river',
    label: 'Chao Phraya east bank and Charoen Krung',
    bbox: [13.7180, 100.5095, 13.7270, 100.5187],
  },
  {
    id: 'B-current',
    label: 'Mid corridor, current shipped box',
    bbox: [13.7240, 100.5239, 13.7330, 100.5331],
  },
  {
    id: 'C-saladaeng',
    label: 'Sala Daeng, Patpong and the Lumphini edge',
    bbox: [13.7255, 100.5310, 13.7345, 100.5402],
  },
  {
    id: 'D-sathon',
    label: 'Sathon spine, south of Silom',
    bbox: [13.7190, 100.5250, 13.7280, 100.5342],
  },
  {
    id: 'E-spine',
    label: 'Silom and Surawong spine, Naradhiwas crossing',
    bbox: [13.7250, 100.5270, 13.7340, 100.5362],
  },
];

const mode = process.argv[2] ?? '--landmarks';
const run = mode === '--boxes' ? () => boxes(CANDIDATES) : landmarks;
run().catch((error) => {
  process.stderr.write(`${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
});
