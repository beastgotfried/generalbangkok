# SiteLens open-data contexts

SiteLens bundles two real OpenStreetMap contexts. Bang Rak is the default.
Ari stays available as the second context. The application reads fixtures at
module load and never calls Overpass at startup.

| Context | ID | Center | Bbox (west, south, east, north) | Half-width |
| --- | --- | --- | --- | ---: |
| Silom, Bang Rak | `bang-rak-silom` | 100.5285, 13.7285 | 100.5239, 13.7240, 100.5331, 13.7330 | 500 m |
| Ari, Phaya Thai | `ari-phaya-thai` | 100.5447, 13.7796 | 100.5382, 13.7733, 100.5512, 13.7859 | 700 m |

The Bang Rak box is about 1.0 km wide and 1.0 km high. The Ari box is about
1.4 km wide and 1.4 km high. Every query is bounded to its declared box.

## Extract records

### Bang Rak (default)

- Provider: OpenStreetMap contributors.
- Endpoint: `https://maps.mail.ru/osm/tools/overpass/api/interpreter`.
- OSM data timestamp: `2026-12-03T00:56:25Z`.
- Retrieved: `2026-12-03T00:57:28.000Z`.
- Query SHA-256: `ccf263bbf279e10717a3d0674d3c08c50f87a6c0d03bc182f477c66f7221029f`.
- Raw response SHA-256: `19d4877d74c80b5f58da214f190349d35e6d01754fd016435bd8f95bbf198092`.
- Fixture SHA-256: `e1b998752bda517944d8842ce4a54b93bb9aca31dac278fe1ce039d5e58f8e48`.
- Raw cache: `data/cache/overpass-ccf263bbf279e107.json` (git-ignored).
- Normalized fixture: `packages/data/src/context.json` and
  `packages/data/src/sites/bang-rak.json`.
- Source record: `data/sites/bang-rak/context-source.json`.
- Notice: `data/sites/bang-rak/NOTICE.md`.

Source coverage in the bounded response:

- 1,753 building ways and 1 building multipolygon relation.
- 816 building ways have an OSM `height` or `building:levels` tag (46.5%).
- 567 drivable highway ways. 178 have a name (31.4%).
- 138 named road ways are not `service` class.

Normalized fixture: 1,642 buildings, 0 retained holes, 556 roads, 3 presets.
Building heights: 7 from an OSM `height` tag, 770 from `building:levels × 3.0 m`,
and 865 from a category default. Road widths: 4 from an OSM `width` tag, 81 from
`lanes × 3.5 m`, and 471 from a highway class default.

The relation has no inner ring. The fixture therefore has no building holes.
Ari keeps the hole path under test.

### Ari

- Endpoint: `https://maps.mail.ru/osm/tools/overpass/api/interpreter`.
- OSM data timestamp: `2026-12-03T00:37:54Z`.
- Retrieved: `2026-12-03T00:39:49.142Z`.
- Query SHA-256: `27db5c5a9cfc778db9a5444016375219f2513071b4062c1fd3d76d76d77617fc`.
- Raw response SHA-256: `1b85b782d06aec23ce26b5b8d504f84f62ca42d1bb33f133e7ca16a3f17ee363`.
- Fixture SHA-256: `87b419e951c0452c2ce65a4d22dae1c20e6081b8590387d366bbfe8c8cd9a878`.
- Raw cache: `data/cache/overpass-27db5c5a9cfc778d.json` (git-ignored).
- Normalized fixture: `packages/data/src/sites/ari.json`.
- Source record: `data/sites/ari/context-source.json`.
- Notice: `data/sites/ari/NOTICE.md`.

The pre-refactor Ari fixture, source record, and notice are kept in
`data/sites/ari/snapshot-2026-12-03/`. The current Ari fixture has the same
1,754 buildings, 724 roads, 6 holes, and 3 presets. Only traceability text
changed.

### Overpass query

The query for each site uses this template with its own bounding box:

```overpassql
[out:json][timeout:180];
(
  way["building"](13.7240,100.5239,13.7330,100.5331);
  relation["building"](13.7240,100.5239,13.7330,100.5331);
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)$"](13.7240,100.5239,13.7330,100.5331);
);
out meta geom;
```

## Synthetic study boundaries

Each context has three synthetic study boundaries:

| Preset | Envelope | Shape |
| --- | --- | --- |
| Study boundary | 60 m × 45 m | Rectangle |
| Courtyard study | 60 m × 50 m | Concave U |
| Compact site | 36 m × 32 m | Rectangle |

They are hypothetical redevelopment boundaries. They are not cadastral plots,
not zoning polygons, and not survey records.

The config names one actual target road way per region. The script does not
invent an ID or a coordinate.

- Bang Rak: Si Lom Road, OSM `way/1366520600`, `secondary`. The selected chord
  is 274.4 m. The largest deviation of an intermediate OSM vertex is 0.5 m.
  The presets face the north side. Mapped building overlaps are 9, 12, and 0.
- Ari: Soi Ari 4, OSM `way/124710070`, `residential`. The selected edge is
  276.4 m. The presets face the north-west side. Mapped building overlaps are
  5, 6, and 2.

The method is the same for both regions. The road points are actual OSM
vertices. The plot edge starts at the modeled half-width plus a 3.5 m
clearance. Every preset vertex stays on one side of the road and inside the
declared bbox. The script selects the side with more mapped building overlap.
The overlap stays visible in each provenance note.

The facing road width is a modeled reserve. It is not a legal road reserve.

## Projection and normalization

- GeoJSON and storage coordinates are longitude, latitude (EPSG:4326).
- Calculation coordinates are local metres from proj4 EPSG:32647.
- No area is calculated in degrees or Web Mercator.
- Coordinates are rounded to 7 decimal places. The tolerance is about 1 cm.
- Rings are open. Outer rings are counter-clockwise. Holes are clockwise.
- A footprint with any vertex outside the bbox is excluded.
- Road lines are clipped to the bbox and split into parts.
- Records are sorted by OSM type and numeric ID.

## Height and width evidence

Heights use this order:

1. An OSM `height` tag from 2 m to 350 m. The fixture marks it `verified`.
2. `building:levels × 3.0 m` for 1 to 120 levels. The fixture marks it `assumed`.
3. A category default. The fixture marks it `assumed`.

Widths use this order:

1. An OSM `width` tag from 2 m to 60 m. The fixture marks it `verified`.
2. An OSM `width:carriageway` tag. The fixture marks it `assumed`.
3. `lanes × 3.5 m`. The fixture marks it `assumed`.
4. A highway class default. The fixture marks it `assumed`.

`verified` means that the source contains the value. It does not mean that a
surveyor measured the value. Every source-height note says `not field-surveyed`.
Every derived note says `estimated`.

## Fixture checksum

`data/sites/<slug>/context-source.json` records `fixture.sha256`. The OSM source
note in the fixture contains the same value. The checksum is the SHA-256 of the
recursively key-sorted fixture JSON. The checksum sentence is removed from
source notes before hashing. This rule avoids a self-reference.

## Runtime and refresh

`packages/data/src/context.ts` exports:

- `siteContext`: the default Bang Rak snapshot.
- `siteContexts`: Bang Rak first, then Ari.
- `bangRakContext` and `ariContext`: named snapshots.

Refresh the default site from its cache:

```bash
node scripts/data/refresh-context.mjs
```

Refresh Ari from its cache:

```bash
node scripts/data/refresh-context.mjs --site ari
```

Fetch new data for one site:

```bash
node scripts/data/refresh-context.mjs --site bang-rak --refresh
```

Use a specific cache file:

```bash
node scripts/data/refresh-context.mjs --site ari --cache data/cache/overpass-27db5c5a9cfc778d.json
```

The default site also writes `packages/data/src/context.json`,
`data/context-source.json`, and `data/NOTICE.md`. Every site writes
`packages/data/src/sites/<slug>.json`, `data/sites/<slug>/context-source.json`,
and `data/sites/<slug>/NOTICE.md`. A failed refresh writes no fixture.

The script tries the working mirror first, then the official Overpass endpoint,
then one other mirror. Each endpoint has a 180 s timeout.

## License

OpenStreetMap data is available under the Open Data Commons Open Database
License 1.0 (ODbL 1.0). Each fixture is a Derivative Database. Distribution must
keep ODbL 1.0, attribution, and share-alike terms. ODbL sections 4.4 and 4.6
apply. This document is not legal advice.

Required attribution:

> © OpenStreetMap contributors. OSM building and road data are available under
> the Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright.

References:

- https://www.openstreetmap.org/copyright
- https://opendatacommons.org/licenses/odbl/1-0/
- https://osmfoundation.org/wiki/Licence/Attribution_Guidelines

## Tests

```bash
npx vitest run packages/data/src/context.test.ts
npx vitest run apps/web/src/scenario-integration.test.ts
```

The data tests inspect both contexts and both source records. They check source
attribution, unique OSM source IDs, fixture checksums, bounded coverage,
geometry, evidence labels, feature coverage, and preset placement. They do not
hard-code an Ari ID.

The engine integration test checks that every preset produces two distinct
schemes with the reference rules.

## Limits

- OSM building footprints are not cadastral parcels.
- OSM road lines are not legal road reserves.
- Neither context has a zoning code or a land-use determination.
- The Silom presets overlap mapped buildings. Those buildings are existing
  context, not part of a study boundary.
- OSM counts change when mappers edit the data.
- Default heights and widths are screening estimates only.
- Service roads and parking aisles are in the road set.
- The presets are hypothetical. They do not prove access, title, development
  rights, or planning approval.
