# OpenStreetMap data notice: Silom

This notice applies to packages/data/src/sites/bang-rak.json and the normalized OpenStreetMap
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
- Overpass endpoint: https://overpass-api.de/api/interpreter
- OSM data timestamp: 2026-12-03T10:00:47Z
- Retrieved: 2026-12-03T10:01:47.930Z
- Query SHA-256: 5cc86bac4136f9a2dbfeb2708978060244785fe0c405e4d1372193e42166db2d
- Raw response SHA-256: 339c5bc19a7f8becc931a15596314d168d97012890198825d5461d511c1d81be
- Fixture SHA-256: bb98f56bee5612ff9389456221a87f0e370da20c7c1862b062ce37b22fca02ba
- Buildings: 1642
- Building holes: 0
- Roads: 556
- Plot presets: 3
- Building height or level tags: 816 of 1753 source building ways (46.5%)
- Named road ways: 178 of 567 (31.4%)
- Named non-service road ways: 138 (24.3%)

The raw Overpass response cache path is data/cache/overpass-5cc86bac4136f9a2.json (git-ignored). The file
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
  `building:levels x 3.0 m` or a category default. These values are not surveyed.
- Estimated road display widths where an OSM width tag is absent. The method is
  the `width:carriageway` tag, `lanes x 3.5 m`, or a highway class default.
  These values are not surveyed and are not legal reserve widths. Reserve evidence remains unknown.
- Generated three synthetic study boundaries near OSM way/1366520600. They are
  not cadastral parcels, not zoning determinations, and not survey records.

The full method is in `docs/DATA.md`.

## Neighbourhood amenity layer

This layer is the neighbourhood points in `data/amenities-bang-rak.json`, imported
at build time by `packages/data/src/amenities.ts`. The application never
calls Overpass at runtime. The layer is a Derivative Database of
OpenStreetMap data under ODbL 1.0. Attribution:
© OpenStreetMap contributors.

- Spatial coverage: west 100.5239, south 13.724, east 100.5331, north 13.733 (EPSG:4326)
- Overpass endpoint: https://maps.mail.ru/osm/tools/overpass/api/interpreter
- OSM data timestamp: 2026-12-03T16:44:52Z
- Retrieved: 2026-12-03T16:46:53.746Z
- Query SHA-256: a3aec51ba478568c1db20abd1128819e4ab687b5e4a78aafb2110e971a3be49f
- Raw response SHA-256: 066e98b5f8314c042c72ddc3c515b6989a15023c2a7aa9196707301317a1002a
- Fixture SHA-256: 2b86fed191562304833585c9cdf617d46bd10c3fef93123ae545f04db10c3cbb
- Records: 167 source elements; 158 emitted points
- Nearest BTS / MRT station: 1
- Bus stops: 16
- Parks and green space: 73
- Universities: 0
- Schools: 17
- Hospitals and clinics: 7
- Markets: 4
- Supermarkets and convenience stores: 35
- Places of worship: 5
- Raw cache: data/cache/amenities-overpass-a3aec51ba478568c.json (git-ignored)

Method: one union query over the declared bbox with `out center meta`.
Ways and relations are reduced to their mapped centre point, and the panel
measures to that point. A point whose centre falls outside the declared bbox
is excluded. Names use `name:en` else `name`; an unnamed record carries a
generated "Unnamed <kind>" name. No geometry is invented. A category with
nothing mapped inside the bbox stays visible in the panel and reads "None
within the mapped area". Mapped amenities are volunteer observations, not a
facilities guarantee.

This section is written by `scripts/data/refresh-amenities.mjs`. Running
`refresh-context.mjs` regenerates this file and drops the section; running
the amenities refresh (even from cache) restores it.

