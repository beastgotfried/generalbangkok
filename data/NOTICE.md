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

<!-- sitelens-zoning:bang-rak:start -->
# Bangkok comprehensive plan 2556 zoning data notice: Silom

This section applies to data/zoning/bang-rak-2556.json under data/ and the zone
records derived from it in packages/data/src/rules.ts.

## Source and license

- Source: Bangkok Metropolitan Administration city planning department plan
  service, https://cpudgiportal.bangkok.go.th/arcgis/rest/services/ข้อมูลผังเมือง_2556/MapServer, layer 0
  ("แผนผังข้อกำหนดการใช้ประโยชน์ที่ดิน 2556"), queried with f=geojson.
- Plan: แผนผังข้อกำหนดการใช้ประโยชน์ที่ดินตามกฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556 (land-use plan sheet, Bangkok comprehensive plan 2013). The plan is a legal instrument published in the
  Royal Gazette on 2013-05-16 (vol. 130, part 41 ก). The service hosts the
  department's machine-readable zoning polygons in EPSG:32647.
- Service license statement: none found on the service at retrieval time.
  No license is invented for it here. The gazette text itself is an official
  instrument; treat the polygon geometry as the department's published data.
- Cross-check dataset: Data: BaanScope (https://baanscope.com/data), CC BY 4.0, license CC BY 4.0
  (https://creativecommons.org/licenses/by/4.0/), retrieved for comparison of the zone FAR and OSR
  figures only. It is aggregated project data, not polygons.
- Retrieved: 2026-12-03T16:53:21.972Z
- Requested bbox (EPSG:32647): 664779.0101835299, 1517722.3910578531, 665767.6918218744, 1518724.341713416
- Bbox coverage of the study area by clipped zone polygons: 100.00%
- Raw response SHA-256: 69302c6c64e348542adff278ad405f7a12bbfaec4948b5c49b1100a3c5195f19
- Fixture SHA-256: 38f10daf35029b48e789f0462f77b9d6ef77d8d85ecd3eb86b6a2da109fed38c
- Raw response cache: data/cache/arcgis-zones-fd8caeff49e7e123.json (git-ignored, not distributed)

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

- Study-plot zone codes resolved from this fixture: พ.5-6
- Agreement at class plus FAR plus OSR level: consistent
- BaanScope aggregates its tracked off-plan projects by use class, FAR and OSR. It publishes no polygons, so a Silom comparison is possible only at class plus FAR plus OSR level.

<!-- sitelens-zoning:bang-rak:end -->
