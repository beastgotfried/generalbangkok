# Neighbourhood lens for Silom

Status: source record and progress note for the neighbourhood amenity layer.
Not legal advice, not a survey. Date: 2026-12, during implementation.
Owned files: `scripts/data/refresh-amenities.mjs`, `data/amenities-bang-rak.json`,
`data/sites/bang-rak/amenities-source.json`, `data/NOTICE.md` (layer section),
`packages/data/src/amenities.ts`, `apps/web/src/Neighbourhood.tsx` and its test.

## 1. Purpose

SiteLens says what the planning code permits. It says nothing about what an
ordinary person checks before buying or building: how far the metro is,
whether there is a park, a school, a hospital, a market. This lens adds the
neighbourhood answer from the same OpenStreetMap source as the context layer.

## 2. Decisions

- The layer uses the declared Silom context bbox from `scripts/data/sites.mjs`
  exactly. No widened query, no invented coordinates. An amenity whose mapped
  point falls outside the bbox is absent from the layer; the panel says so.
- Distance is a straight line from the study boundary's midpoint (the mean of
  its vertices, projected to EPSG:32647 local metres) to each amenity's mapped
  point. It is never called a routed walk. Walking time assumes a steady
  4.8 km/h pace (80 m per minute) and states the pace on screen.
- Ways and relations are reduced to their mapped centre point (Overpass
  `out center`). The panel measures to that point and says so.
- Distances recompute from React state whenever the plot changes. Nothing is
  baked at build time against a fixed point.
- An empty category stays visible and reads "None within the mapped area".
  It is never omitted and never shown as a large number.

## 3. What Overpass returned (probe)

First probe (2026-12-03): the mail.ru mirror answered HTTP 504 and the script
moved on to overpass-api.de, which answered. Raw counts inside the bbox:
- 2 rail-station-tagged points, of which one is a bus terminal and one is
  MRT Sam Yan (`railway=station`, `station=subway`, name "Sam Yan"). BTS
  Sala Daeng and MRT Si Lom platform nodes sit east of the declared bbox and
  are not in the layer.
- 15 named bus stops.
- 78 park / garden / grass / playground / pitch ways.
- 17 school-tagged buildings and campuses. No university mapped in the bbox.
- 7 hospitals and clinics, including Bangkok Christian Hospital.
- 4 named markets: Patpong Night Market, Silom Square, a Soi 10 market, and
  Lalai Sap Market.
- 36 supermarkets and convenience stores, mostly 7-Eleven.
- 6 places of worship, including Wat Hua Lamphong.

The full record with query SHA-256, raw SHA-256, fixture SHA-256, and per
category counts goes into `data/sites/bang-rak/amenities-source.json` and the
layer section of `data/NOTICE.md`.

## 4. Open questions

- None blocking. Entrances (`railway=subway_entrance`) exist near the north
  edge but are unnamed; they are excluded so the "nearest station" row does not
  name a doorway instead of a station.

## 5. What the lens says for the default Silom study

Default study: the `study-boundary` preset on Si Lom Road, midpoint about
100.52864, 13.72627. Straight-line figures the code produces (EPSG:32647
local metres, 4.8 km/h pace):

| Category | Nearest mapped | Distance | Panel text |
| --- | --- | ---: | --- |
| Station | Sam Yan (`node/12803915078`) | 660 m | 660 m · about 8 min on foot |
| Park | Unnamed grass area (`way/1236765196`) | 102 m | 102 m · about 1 min on foot |
| School | Unnamed school, a Kwong Chow campus building (`way/1214837623`) | 269 m | 269 m · about 3 min on foot |
| University | none mapped in the bbox | — | None within the mapped area |
| Hospital | Bemika Clinic (`way/1211935636`) | 90 m | 90 m · about 1 min on foot |
| Market | Lalai Sap Market (`way/1236765197`) | 116 m | 116 m · about 1 min on foot |
| Food shop | CJ (`node/11484488389`) | 29 m | 29 m · under a minute |
| Bus stop | Silom Plaza (`node/10726005982`) | 177 m | 177 m · about 2 min on foot |
| Worship | Unnamed place of worship (`node/4134821076`) | 47 m | 47 m · about 1 min on foot |

## 6. Verification status

- `npm run check`: typecheck, 153 unit tests (18 files), and the production
  build all pass. The 143 pre-existing unit tests are unchanged in count of
  files; 10 new neighbourhood tests were added.
- `npx playwright test tests/e2e`: 31 pass (30 pre-existing + 1 new
  neighbourhood test). Panel screenshot at `.artifacts/neighbourhood-panel.png`.
- The panel DOM was probed for overflow: 9 rows, no horizontal overflow in the
  audit pane, distances match the table above on a clean load.
- Overpass reached on the second endpoint after the mail.ru mirror answered
  504; the retry ladder behaves as documented in the context script.
