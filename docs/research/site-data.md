# Site data availability for Silom, Bang Rak, Bangkok

Status: research log and final report. Desktop research from outside Thailand, 2026-12-04.
Purpose: decide what a feasibility tool can honestly show versus label unknown.
Study area: Silom, Bang Rak district, Bangkok, Thailand.
Related: `docs/research/regulations.md` (rule profile), `packages/data` (OSM context snapshot).

Availability legend:

- **FREE-OPEN** — open licence, bulk download or REST/WMS/API, integrable without a contract.
- **FREE-WEB** — public webmap/PDF/search tool, no open-data licence, scraping not permitted.
- **FREE-KEY** — free but requires registration and an API key.
- **PAID / SUBSCRIPTION** — commercial licensing needed.
- **ENQUIRY** — only available as a request to a utility/agency, per case, possibly formal letter.
- **NONE** — no public layer found; fallback is a documented assumption or "unknown".

Two practical caveats apply to every Thai government URL:

1. Several `.go.th` portals were unreachable from the research host (TLS/firewall, exit country).
   The catalog URLs below were verified through the government catalog (search index shows the
   dataset title, format, licence field and download counts). Download links must be re-verified
   from Thailand or a compatible host before bundling.
2. Most catalogues carry per-resource licences. Thai government catalogues usually use the
   Open Data Common licence or "License not specified". Check each resource before reuse.

## Master table

| # | Layer | Exists? | Access | Format | Licence | Resolution / currency | URL |
| - | ----- | ------- | ------ | ------ | ------- | --------------------- | --- |
| G1 | Soil investigation boreholes (BMA) | Yes | FREE-WEB | Webmap | Not stated | Point map, all 50 BMA districts; update cycle unknown | https://gidapp1.bangkok.go.th/bmasid (help page: https://webportal.bangkok.go.th/bmahelpdesk/page/sub/22705/) |
| G2 | Engineering soil database, lower central plain (Kasetsart Univ.) | Yes | FREE-WEB | Web DB | Academic | 416 boreholes since 1986, 6 km grid | http://www.gerd.eng.ku.ac.th/soildb/about.html |
| G3 | DMR survey drill holes (mineral exploration) | Yes | FREE-OPEN | ArcGIS REST (EPSG:32647) | Not stated | National, point | https://gisportal.dmr.go.th/arcgis/rest/services/MINERAL/%E0%B8%AB%E0%B8%A5%E0%B8%B8%E0%B8%A1%E0%B9%80%E0%B8%88%E0%B8%B2%E0%B8%B0%E0%B8%AA%E0%B8%B3%E0%B8%A3%E0%B8%A7%E0%B8%88/MapServer |
| G4 | Highway / rural-road boreholes (DOH, DRR) | Yes | FREE-OPEN | CSV/KML/XML | Open (ODC-style) | Along road corridors, outside Silom mostly | https://opendata.doh.go.th/dataset/boring_pnt · https://dataportal.drr.go.th/dataset/dataset_11_01 |
| G5 | Borehole logs with SPT/CPT readings, city-wide | No | NONE | — | — | — | Closest public: G1/G2. Full logs are private/commissioned |
| G6 | Land subsidence rates (DGR) | Partial | FREE-WEB | Reports, webmap (SmartGIS) | Not open-data | Benchmarks since 1978; period maps in reports | http://smartgis.dgr.go.th/dgr_gis/map/3D/ ; literature: https://www.mdpi.com/2071-1050/14/17/10908 , https://pmc.ncbi.nlm.nih.gov/articles/PMC11875053/ |
| G7 | Subsurface/groundwater zones (DGR SmartGIS) | Yes | FREE-WEB | Webmap | Not open-data | National groundwater/resource maps | http://smartgis.dgr.go.th/dgr_gis/map/3D/ |
| G8 | Water main network (MWA) | Not public | ENQUIRY | Request form + internal GIS | — | — | Public portal (service areas, outages): https://gismobileportal.mwa.co.th/ ; request form page: https://gisonline.mwa.co.th/fvt_gis/ |
| G9 | Electricity network, underground cables (MEA) | Partial | FREE-KEY / PAID | Map API (Vallaris), 1:1000 base | ToS, price on request | BKK+Nonthaburi+Samut Prakan, kept updated | https://vallaris.mea.or.th/home/main ; service page: https://www.mea.or.th/other-services/geographic-information-system |
| G10 | Gas network (PTT) | Not public | ENQUIRY | — | — | — | No public map found. PTT NG distribution enquiry only |
| G11 | Telecom ducts (AIS/True/NT) | Not public | ENQUIRY | — | — | — | No public map found; per-operator enquiry |
| G12 | Sewer network (BMA Drainage & Sewerage) | Not public | ENQUIRY | Web systems only | — | — | https://flood.bangkok.go.th/pages/map ; sewer-connection permit inside BMA OSS: https://webportal.bangkok.go.th/sathon/page/main/3943 |
| G13 | One-stop utility permit system (BMA) | Yes | FREE-WEB | Web workflow | — | Live system | https://bma-utility.bangkok.go.th/ |
| T1 | MRT Blue Line railway safety zone (underground, Silom side) | Yes | FREE-OPEN (law) | Royal Gazette PDF + drawn plan | Public law | Gazette 2024; plan 1:50,000; detailed map free at MRTA HQ | https://www.mrta.co.th/en/announce1/20419 (PDF: https://www.mrta.co.th/storage/content/pdf/akYeJJOt9xvL8A0XSBYLQjXACnezuqq2.pdf) |
| T2 | MRT construction conditions in safety zone | Yes | FREE-OPEN (law) | Announcement PDFs | Public law | 2025 conditions; 2026 criteria + fees | https://www.mrta.co.th/en/announce1/32255 ; https://www.mrta.co.th/en/guide-for-people/11710 |
| T3 | BTS (Silom Line) building restriction corridor | Not found | NONE | — | — | — | No gazetted safety-zone for the BMA-owned BTS found. See notes |
| T4 | Transit lines + stations (official vectors) | Yes | FREE-OPEN | CSV/SHP-ish from catalogs | ODC / not specified per resource | varies 2022-2026 | https://data.go.th/dataset/bts_line · https://data.go.th/dataset/rail_station · https://data.bangkok.go.th/dataset/mrt · https://data.bangkok.go.th/dataset/bangkok-mass-transit-system-bts |
| T5 | BMA city-plan checker (zones, blocks, 500 m station rule) | Yes | FREE-WEB | Web app (Check ผังเมือง) | — | Current plan | https://cityplangis.bangkok.go.th/cpdPortal/index.php/news_220223-002/ |
| F1 | BMA flood risk / watch points | Yes | FREE-OPEN | CSV (CKAN) | Open Data Common | By district, updated yearly (2025 set seen) | https://data.go.th/dataset/flood_risk · https://data.go.th/dataset/risk-flood-bangkok-area (origin: https://data.bangkok.go.th/dataset/risk-flood-bangkok-area) |
| F2 | Recent flood extent WMS (GISTDA) | Yes | FREE-KEY | WMS / GeoJSON | "License not specified", key required | Last 7 / 30 days, hourly flood forecast | https://opendata.gistda.or.th/dataset/floodcheck (live WMS: flood-innotech.gistda.or.th) ; disaster platform: https://opendata.gistda.or.th/dataset/flood-disaster-data |
| F3 | Flood history by year (GISTDA) | Yes | FREE-WEB | Webmap | — | 2005-2020 annual | https://flood.gistda.or.th/ |
| F4 | Flood risk map FRAM (insurance + GISTDA, 20 yrs) | Yes | FREE-WEB | Webmap | — | 2549-2568 dataset | https://fram.gistda.or.th/ |
| N1 | Air quality PM2.5 (PCD, Air4Thai) | Yes | FREE-OPEN (API) | JSON/XML API, hourly+daily | "License not specified" on catalog | Live, 182 stations; near-Silom: 12t (Chong Nonsi), 50t (Rama IV) | API: https://air4thai.pcd.go.th/services/getNewAQI_JSON.php ; catalog: https://envilink.go.th/dataset/air-quality-pm2point5 |
| N2 | Noise levels (PCD stations) | Yes | FREE-OPEN (station list), FREE-WEB (reports) | CSV list; daily Leq web; annual PDF | ODC (list); reports public | Daily; annual annex BKK 2024 | https://data.go.th/dataset/noise-monitor · http://www.noise4thai.net/ · annual PDF: http://noisemonitor.net/web/download_report.php?file=noise_annual_bkk2024 |
| N3 | City-wide noise map (grid) | No | NONE | 2001 report PDF only | — | Outdated | https://datacenter.dcce.go.th/... (B.E. 2544 report) |
| N4 | Schools (OBEC) in BMA | Yes | FREE-OPEN | Point dataset | ODC-style | Live | https://data.go.th/dataset/bec_school |
| N5 | BMA main public parks + green space | Yes | FREE-OPEN | Point dataset | ODC-style | 2015+ | https://gdcc.data.go.th/dataset/public_park · https://data.bangkok.go.th/dataset/mappark |
| N6 | BMA-run hospitals | Yes | FREE-OPEN | Point dataset | ODC-style | Live | catalog: https://gdcc.data.go.th/dataset/?groups=public-health (ที่ตั้งโรงพยาบาลสำนักการแพทย์) |
| N7 | Private hospitals, markets, convenience retail | No official | FREE-OPEN (OSM) | OSM data | ODbL | Community | OSM (already used by SiteLens) |
| N8 | Crime statistics | Yes, national/statistical | FREE-OPEN (stats) | CSV/XLS | Open Data Common | Annual, 4 crime groups, national; district-level exists for police data | https://data.go.th/dataset/rtp_crimes_stat · https://data.go.th/dataset/kpisbangkok_1103 · https://www.arrest.police.go.th/ |
| N9 | Street/neighbourhood crime map | No | NONE | — | — | — | — |
| N10 | Mobile/broadband coverage by area | No open | NONE (open) | National % statistics only | Open Data Common | Annual national stats | https://datacatalog.nbtc.go.th/dataset/dataset68_12_25 · https://ttid.nbtc.go.th/th/ · commercial per-area: Ookla/Nperf, paid |
| N11 | 3D buildings (view corridors / overshadowing) | Yes | FREE-KEY | 3D Tiles, LOD1+LOD2 (GeoTwin) | Key required; licence not stated | GISTDA GeoTwin, nationwide | https://opendata.gistda.or.th/dataset/gistda-3d-tiles (key: https://api-gateway.gistda.or.th) |
| N12 | Traffic CCTV positions | Yes | FREE-KEY | Webmap/WMS (floodcheck bundle) | Key required | Live imagery | https://opendata.gistda.or.th/dataset/floodcheck (CCTV resources) |
| L1 | Parcel geometry (DOL) | Yes, gated | ENQUIRY / FREE-WEB | Web (LandsMaps); API after written request | Gated | Per title | API dataset: https://gdcatalog.go.th/dataset/gdpublish-mapland-parcel ; LandsMaps: https://landsmaps.dol.go.th/ |
| L2 | Land appraisal values (Treasury) | Yes | FREE-OPEN | Web + API + yearly CSV | Open Data Common | Yearly | https://assessprice.treasury.go.th/ ; API doc: https://www.nso.go.th/nsoweb/storage/cunsuss_news_form/2024/20240111122129_35594.pdf ; dataset: https://data.go.th/dataset/land-valuation |
| L3 | Waterway setback rule | Yes (law) | FREE-OPEN (law) | Gazette PDF | Public law | In force | MR 55 (B.E. 2543) cl. 42: https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf |
| L4 | Road/railway easements | Partial | FREE-OPEN (law) | Gazette | Public law | In force | MR 55 cl. 41-44; Railway ROW (SRT) Act 2464 s.74 (4 m) — SRT only, not BTS/MRT |
| L5 | Building permits, past approvals, open bulk | No bulk | ENQUIRY | Per-record at district office | — | — | BMA OSS tracks own applications: https://webportal.bangkok.go.th/sathon/page/main/3943 ; district lookup by permit no.: https://webportal.bangkok.go.th/sathon/page/sub/5630 |
| L6 | BMA building dataset (datastore API) | Candidate | FREE-OPEN (API) | CKAN datastore_search | "License not specified" | Unknown | https://data.bangkok.go.th/th/dataset/bfa7b026-a6c7-48c5-88bf-f6b28aa1b4f3/resource/e29f9d8b-c6be-440a-b383-9329cdc5632c — must verify content from Thailand |
| L7 | Approved EIA project list (nearby major schemes) | Yes | FREE-OPEN | Search DB + dataset, since 1992 | Open/public | Live | https://eia.onep.go.th/ · open list: https://www.onep.go.th/open-data-approved-eia-project/ · https://onep.gdcatalog.go.th/dataset/database1 |

## Notes per layer

### G1-G5 Soil and geotechnical

- No single nationwide public engineering-borehole database with logs exists. BMA keeps its own
  soil-investigation borehole map (G1, สำนักการโยธา BMA). Kasetsart University's GERD system (G2)
  is the longest-running engineering soil database for the Bangkok plain. DMR's ArcGIS MapServer
  (G3) holds *mineral* exploration holes, not engineering logs. DOH/DRR boreholes (G4) are
  road-project holes, mostly outside Silom.
- Pile design in Bangkok actually depends on: Bangkok Clay thickness and stiffness (soft clay
  about 10-18 m isopach in the central plain; two sand layers below), SPT-N profiles, and
  piezometric drawdown (negative skin friction on piles). Public substitutes: KU database, the
  Chula geotechnical database thesis (https://digital.car.chula.ac.th/chulaetd/70318/), and
  published statistics (https://link.springer.com/article/10.1007/s10706-023-02390-z). A
  developer still commissions its own boreholes per tower; that is private cost, not a data gap.
- Honest fallback for the tool: a documented statement "Bangkok clay 10-18 m deep in the central
  plain; downdrag expected; piles to first/second sand; site boreholes required", sourced to the
  literature above. No per-plum layer can be shown.

### G6-G7 Subsidence and groundwater

- Monitored since 1978 (DGR, RTSD, AIT benchmarks). Historic inner-Bangkok rates up to 10 cm/yr
  have eased; current centre rates are on the order of a few cm/yr per 2016-2019 PS-InSAR and DGR
  reports. No open raster/WMS of subsidence rates. DGR SmartGIS (G7) is a public webmap of
  groundwater/resource zones. Underground water extraction in Bangkok is a controlled zone under
  the Groundwater Act B.E. 2520.
- Fallback: qualitative statement + cited rate range. Do not draw a subsidence contour.

### G8-G13 Buried utilities

- The pattern is uniform: distribution utilities keep alignments internal. Developer process is
  enquiry by utility:
  - water: MWA GIS service form (gisonline.mwa.co.th/fvt_gis);
  - power: MEA map/API service with licence pricing (vallaris.mea.or.th; 1:1000 digital base in
    BKK/Nonthaburi/Samut Prakan);
  - telecoms: each operator separately; gas: PTT, no public map found;
  - sewers: BMA Drainage & Sewerage (flood.bangkok.go.th is situational, not network).
- The administrative wrapper is the BMA one-stop utility construction permit system (G13,
  bma-utility.bangkok.go.th) plus per-district civil-work permits (BMA OSS).
- Fallback: tool states "utility alignments are per-utility enquiries; not shown", possibly with
  links to the three enquiry channels. That is the honest answer.

### T1-T3 Rail tunnels and BTS

- Confirmed: the Ministry of Transport gazetted a railway safety zone for the MRT Blue Line
  (สายเฉลิมรัชมงคล, Royal Gazette vol. 141 special part 232 ง, 26 Aug 2024; announcement 30 Jul
  2565) covering Silom, Suriyawong, Si Phraya and Maha Phruettharam subdistricts of Bang Rak
  (T1, OCR of the PDF verified the subdistrict list and the MRTA Act 2543 s.37 basis). The zone
  is defined by the attached plan (1:50,000 schematic) plus a detailed map available free at
  MRTA HQ; MRTA must keep boundary markers (regulation B.E. 2550).
- Permitting consequence (T2): inside the zone, building/altering/demolishing structures that
  affect the railway needs MRTA approval with an impact check before the building-control
  authority acts (MRTA Act 2543 s.38). MRTA published conditions (2568, announce1/32255) and
  2569 criteria + fee rates. A Silom tool must flag "inside MRTA safety zone → MRTA consent
  required" if it can georeference the zone. The gazetted boundary plan is the georeference risk:
  the 1:50,000 plan is schematic; the metered geometry lives in MRTA's own map. Honest handling:
  implementation: overlay the schematic corridor as "approximate, verify with MRTA", or keep a
  qualitative flag.
- BTS: not found. BTS is BMA-owned under BTSC concession; the MRTA safety-zone regime does not
  cover it. No gazetted building-restriction corridor for the BTS viaduct was found. SRT's 4 m
  rule (Railway/Highway Act 2464 s.74) applies to SRT lines, not BTS. Fallback: "unknown —
  distance-to-structure conditions come from BMA/BTSC on application", a per-project enquiry.

### T4-T5 Transit and zoning context

- Official, downloadable transit vectors exist (T4): BTS lines, MRTA/MRT stations with
  coordinates and operating status (Department of Rail Transport), BTS stations, MRT Blue Line
  alignment. Free, in CKAN catalogs; per-resource licence fields vary ("Open Data Common" or
  "License not specified") — check each resource before bundling.
- BMA's own Check ผังเมือง app (T5) implements the 500 m from station rule and block FAR
  standards; useful as a cross-check reference for the SiteLens rules, not as an API.

### F1-F4 Flood and drainage

- Three distinct public layers: (1) BMA flood risk and watch points per district incl. Bang Rak
  (CSV, coordinates, project status) — the street-level flood-history substitute that exists;
  (2) GISTDA WMS of recent flood extents and hourly flood forecast (free API key);
  (3) GISTDA annual flood-history maps 2005-2020 and the FRAM insurance risk map. BMA's district
  map service also exposes DP_RISK_FLOOD437 points
  (https://district.bangkok.go.th/arcgis/rest/services/MapViewerDP/MapServer/20).
- Caveat: "street-level flood history" in Bangkok is represented by the risk/watch POINT list,
  not by polygon inundation per street. Use F1 as the honest flood layer; F2 for current events.

### N1-N3 Air and noise

- Air: live official hourly PM2.5 API (verified working, 182 stations; near-Silom stations 12t
  Chong Nonsi and 50t Rama IV). Historical per-hour/daily files exist on the Envilink catalog.
  Licence "not specified" — usable, but attribution/terms must be checked before public demo.
- Noise: PCD station Leq daily + annual report; no grid noise map (the only Bangkok-wide noise
  map is the 2001 report). Fallback: nearest-station value + qualitative note.

### N4-N7 Amenities

- Schools (OBEC), BMA parks, BMA hospitals: official points, free. Private hospitals and markets:
  no consolidated official layer; OSM (ODbL — keep the attribution/share-alike discipline the
  project already applies). Convenience retail: OSM.

### N8-N10 Crime, coverage, traffic

- Crime: statistics only (annual, police "4 groups", national; some district-level tables).
  No published crime map. Fallback: nothing or a qualitative statement; never per-plum crime.
- Mobile/broadband: NBTC publishes national penetration stats, not coverage by area. Commercial
  per-area data (Ookla Speedtest Intelligence etc.) is paid. Fallback: qualitative
  ("central CBD; all three MNOs 5G; fixed broadband by 3-4 ISPs"), sourced to NBTC statistics.
- Traffic: no public traffic-flow speed layer found for Silom; GISTDA CCTV WMS gives live camera
  presence, not speeds. Fallback: qualitative.

### N11-N12 3D/view

- The single best find for view corridors: GISTDA GeoTwin 3D Tiles with LOD1/LOD2 building models
  covering Bangkok (free API key via api-gateway.gistda.or.th). This gives real neighbouring-mass
  context for view/overshadowing analysis. Licence field: "License not specified" on the catalog
  page — verify terms before a public demo redistributes derived data. OSM building heights remain
  a fallback with partial coverage.

### L1-L2 Cadastre and appraisal

- Parcel geometry: DOL LandsMaps shows parcel shapes/titles free on the web. A documented API
  exists but is gated: written request + consumer key/secret + quota 100,000 req/day (per the
  GD-catalog dataset card). Certified paper copies of parcel maps are cheap per the fee schedule
  (example branch prices: map copy THB 5 + witness fee THB 20; fee tables are branch-specific —
  published branch FAQ pages, e.g. https://www.dol.go.th/rayong/ask-question/faqs-1770282651/).
  This is a "formal request, possible", not a public bulk download.
- Appraisal: Treasury API and yearly CSV are public and documented (L2). Useful sealed:
  capital values per parcel, no geometry with the open CSV.

### L3-L4 Easements and setbacks

- Waterway setback is squarely covered by Ministerial Regulation No. 55 (B.E. 2543), clause 42
  (verified from the PDF): public water source narrower than 10 m → 3 m; 10 m and wider → 6 m;
  large water bodies (บึง/ทะเลสาบ/ทะเล) → 12 m. Clause 41 sets road setbacks; clause 44 the
  2x-height/distance rule to the opposite street line. These extend the existing SiteLens rules
  cleanly, with the canal network as geometry input (OSM waterways + BMA canal data).
- Formal easements/rights of way beyond statutes: title-deed annotations (ภาระจำยอม) exist on the
  physical title deed; no open registry. Fallback: "check title deed".

### L5-L7 Permits and approvals

- Building permits: no open bulk dataset of issued permits. Public path is per-record at the
  district office (search by permit number, then request a copy) and BMA OSS for your own
  application. Enquiry-only. A promising candidate is the BMA "ข้อมูลอาคาร" datastore API (L6)
  — building data maintained by BMA (possibly from permits); title suggests buildings, but
  schema/currency is unverified from outside Thailand. Treat as candidate requiring a 30-min check.
- Approved EIA project lists (since 1992) are public and searchable (Smart EIA Plus, L7). This
  lets the tool show what major projects were environmentally approved nearby — closest thing to
  "what has actually been approved". EIA applies to large buildings (>= 10,000 sq m etc.), so it
  covers significant neighbours, not shop-houses.

## The three answers

### 1. Day-integrable vs multi-week licensing

Under a day (free, HTTP-downloadable or API, no legal work):

- N1 air quality API (live + historical steward).
- T4 transit stations/lines official CSVs.
- N4/N5/N6 schools, parks, BMA hospitals points.
- F1 BMA flood risk points CSV.
- N8 crime statistics (national stats only).
- L2 appraisal API/CSV.
- N2 noise station list + nearest-station readout.
- F2 GISTDA flood WMS after free key registration (register key ~1 day turnaround; assume next day).
- N11 GISTDA 3D Tiles after the same key.

Multi-week or contract work:

- L1 parcel geometry (written request to DOL, key issue, or per-title LandsMaps transcription).
- G8-G12 utility alignments (utility-by-utility enquiries, possibly signed requests and fees).
- T1/T2 MRT zone geometry to metered accuracy (gazetted plan is schematic; MRTA map access and
  georeferencing, plus legal review of conditions).
- N10 area-level broadband/coverage (commercial licensing, e.g. Ookla/other vendors).
- G1-G4 soil data beyond the above (BMA app scraping is not permitted; DMR MapServer is usable
  but mineral-domain; academic DBs need agreements for redistribution).

### 2. Free and openly licensed for a public demo

- All data.go.th / data.bangkok.go.th datasets listed (check each resource's licence field:
  usually Open Data Common → public-use conditions with attribution; some say "License not
  specified", treat cautiously).
- GISTDA WMS and 3D Tiles with a free key (licence not stated on catalog; verify before
  redistribution of derived datasets; using their live service in a demo is lower risk).
- OSM (already in SiteLens) under ODbL: attribution "© OpenStreetMap contributors", share-alike
  for derived databases; keep the existing practice.
- Laws/gazette texts: public domain as Thai law.
- MWA/MEA portals: NOT open; do not build a public demo on scraped utility data.
- Air4Thai: usable for a demo with attribution and a terms check (catalog licence unspecified).

### 3. Honest fallbacks where no data

- G5 borehole logs → documented assumption (clay depth range, downdrag, sand layers) with citations.
- G6 subsidence rates → qualitative statement, cited range, no map.
- G8-G12 utility alignments → "per-utility enquiry" statement with links; nothing drawn.
- T3 BTS corridor → "unknown; conditions issued per application" statement.
- N3 noise map → nearest PCD station + qualitative.
- N9 street crime → nothing, or district-level statistic with a big caveat.
- N10 coverage/speed by area → qualitative CBD statement citing NBTC stats.
- N12 traffic speeds → qualitative (CCTV presence only).
- L5 permits → per-record enquiry instructions; L6 candidate to verify.
- L1 parcel polygons → unknown until DOL request granted; tool must stay plot-drawn by the user.

## Unverified / to check from Thailand

1. Actual download URLs on data.bangkok.go.th (host unreachable from research exit) — the same
   datasets mirror onto data.go.th, re-verify handles there.
2. BMAgis soil app (gidapp1.bangkok.go.th) reachability and whether a REST/WMS feed exists.
3. LandsMaps current URL and feature set (landsmaps.dol.go.th unreachable from here).
4. MEA Vallaris: public vs subscription layers and pricing.
5. Numeric width of the MRT Blue Line safety-zone corridor (gazetted plan is schematic).
6. BMA "ข้อมูลอาคาร" datastore content, schema and currency (L6).
7. Per-resource licence fields of every catalog dataset before bundling.
8. Exact DOL fee schedule for digital parcel data at the Bang Rak Land Office.
