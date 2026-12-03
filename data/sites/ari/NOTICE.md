# OpenStreetMap data notice: Ari

This notice applies to packages/data/src/sites/ari.json and the normalized OpenStreetMap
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

- Context: Ari, Phaya Thai, Bangkok
- Context ID: ari-phaya-thai
- Spatial coverage: west 100.5382, south 13.7733, east 100.5512, north 13.7859 (EPSG:4326)
- Approximate half-width: 700 m
- Overpass endpoint: https://maps.mail.ru/osm/tools/overpass/api/interpreter
- OSM data timestamp: 2026-12-03T00:37:54Z
- Retrieved: 2026-12-03T00:39:49.142Z
- Query SHA-256: 27db5c5a9cfc778db9a5444016375219f2513071b4062c1fd3d76d76d77617fc
- Raw response SHA-256: 1b85b782d06aec23ce26b5b8d504f84f62ca42d1bb33f133e7ca16a3f17ee363
- Fixture SHA-256: 87b419e951c0452c2ce65a4d22dae1c20e6081b8590387d366bbfe8c8cd9a878
- Buildings: 1754
- Building holes: 6
- Roads: 724
- Plot presets: 3
- Building height or level tags: 419 of 1854 source building ways (22.6%)
- Named road ways: 93 of 732 (12.7%)
- Named non-service road ways: 87 (11.9%)

The raw Overpass response cache path is data/cache/overpass-27db5c5a9cfc778d.json (git-ignored). The file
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
- Estimated road reserve widths where an OSM width tag is absent. The method is
  the `width:carriageway` tag, `lanes x 3.5 m`, or a highway class default.
  These values are not surveyed.
- Generated three synthetic study boundaries near OSM way/124710070. They are
  not cadastral parcels, not zoning determinations, and not survey records.

The full method is in `docs/DATA.md`.
