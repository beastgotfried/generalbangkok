# OpenStreetMap data notice: Silom

This notice applies to packages/data/src/sites/bang-rak.json and packages/data/src/context.json and the normalized OpenStreetMap
records in this repository.

## Source and license

- Source: OpenStreetMap contributors, https://www.openstreetmap.org
- License: Open Data Commons Open Database License (ODbL) 1.0
- License text: https://opendatacommons.org/licenses/odbl/1-0/
- Copyright and attribution: https://www.openstreetmap.org/copyright
- Attribution: © OpenStreetMap contributors

The context fixture is a Derivative Database of OpenStreetMap data. Distribution
must keep the ODbL 1.0 terms, attribution, and share-alike terms. A Produced Work
can use another license only when it follows the ODbL attribution conditions.
The normalized fixture is the machine-readable Derivative Database. The refresh
script documents the alterations. ODbL section 4.6 applies.
This statement is not legal advice.

## Extract record

- Context: Silom, Bang Rak, Bangkok
- Context ID: bang-rak-silom
- Spatial coverage: west 100.5239, south 13.724, east 100.5331, north 13.733 (EPSG:4326)
- Approximate half-width: 500 m
- Overpass endpoint: https://maps.mail.ru/osm/tools/overpass/api/interpreter
- OSM data timestamp: 2026-12-03T00:56:25Z
- Retrieved: 2026-12-03T00:57:28.000Z
- Query SHA-256: ccf263bbf279e10717a3d0674d3c08c50f87a6c0d03bc182f477c66f7221029f
- Raw response SHA-256: 19d4877d74c80b5f58da214f190349d35e6d01754fd016435bd8f95bbf198092
- Fixture SHA-256: ae25387fdbb692dd526eca28f1277e2e28e9aa7c1b2b0852eeef2c06fdefa536
- Buildings: 1642
- Building holes: 0
- Roads: 556
- Plot presets: 3
- Building height or level tags: 816 of 1753 source building ways (46.5%)
- Named road ways: 178 of 567 (31.4%)
- Named non-service road ways: 138 (24.3%)

The raw Overpass response cache path is data/cache/overpass-ccf263bbf279e107.json (git-ignored). The file
is not distributed in the repository.

## Changes to the source data

- Selected building ways, building multipolygon relations, and selected drivable
  highway ways in the declared bounding box.
- Joined relation member ways into open rings. Kept inner rings as holes.
- Clipped road lines to the bounding box and split disjoint parts.
- Sorted records by OSM type and numeric ID.
- Projected with proj4 from EPSG:4326 to EPSG:32647. Local metres use the
  declared origin. No area is calculated in degrees or Web Mercator.
- Estimated building heights where an OSM height tag is absent. The method is
  `building:levels x 3.0 m` or a category default. These values are not surveyed.
- Estimated road display widths where an OSM width tag is absent. The method is
  the `width:carriageway` tag, `lanes x 3.5 m`, or a highway class default.
  These values are not surveyed and are not legal reserve widths. Reserve evidence remains unknown.
- Generated three synthetic study boundaries near OSM way/1366520600. They are
  not cadastral parcels, not zoning determinations, and not survey records.

The full method is in `docs/DATA.md`.
