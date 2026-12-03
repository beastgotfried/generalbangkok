# Competitor survey: plot feasibility screening tools

Status: COMPLETE (survey of 2026-12-03, written incrementally during research).

Scope: Software that screens a plot — zoning envelope, massing, rules — for a developer audience, plus adjacent data vendors and regional tools.
Method: web search, primary sources preferred (product sites, docs, pricing, help centres, release notes).
Verification legend:
- [PRIMARY:url] — verified on the product's own site/docs.
- [SECONDARY:url] — partner/council/official announcement or credible third party.
- [REVIEW-ONLY] — seen only on review/listicle sites.
- [UNVERIFIED] — could not verify beyond a snippet; stated as such.

## Comparison table

| Product | Market | Zoning rules encoded | Rule citations | Auto massing | 3D context / street view | Irregular plots | Pricing |
|---|---|---|---|---|---|---|---|
| TestFit | US + intl | None — user-entered FAR/parking params | None | Yes (interactive solver) | Own massing, no auto city context | Yes | $75–195/user/mo |
| Autodesk Forma | Global | Manual "Constraints"; Zoneomics ext. US/CA | None | Yes (generative) | Real bldgs/terrain via data marketplace; no street view found | Yes | Subscription (Autodesk) |
| Giraffe | AU (now also US) | AU planning data layers (data partners) | Not per rule | Yes (configurable engines) | 3D map mode; street view not found | TOD | Not published |
| Archistar | Australia | Council planning controls, hand-normalised | Yes in AI PreCheck (clause + measured + required) | Yes (generative) | 3D; flood/bushfire/heritage overlays; street view not found | TOD | Free–A$595/mo |
| Deepblocks | US only | ~300 US cities digitized on request | "linked to ordinance sources" (LinkedIn only) | Yes (instant 3D massing) | No real-context claim | TOD | From $99.99/mo |
| RunEnvelope | NYC only | Full Zoning Resolution + overlays | Yes — citations on every claim | Yes (legal scenarios, floors drawn) | Own massing; no surroundings/street view | Yes — irregular, split-zone, assemblage | Free check; $149–499/report; Pro $4,990/yr |
| Plotwise | Bangkok (zone ย.9) + Dubai/Mumbai/custom | Compiled from gazette PDFs, page+line pointers | Yes — page, line, Thai quote per value | Yes — 3 designs (podium-tower, slab, low-rise) | Real OSM buildings in 3D; no street view | Yes (draw/import DXF/KML/GeoJSON) | Free, MIT, open source |
| Plotlogic | Dubai | Dubai Building Code clause register | Formula-level arithmetic per figure; not statute-cited | Yes (envelope + tower plate, 3 capacity bands) | Building only; no context | Yes (draw/classify edges) | Not published |
| Snaptrude | Global, US data focus | Site Analysis: Zoneomics + gov sources (US) | Research Agent returns cited answers | Yes (AI-driven, editable) | Design 3D; no street view claim | Yes | Free; Pro/Max credits |
| Envelope.city (TitleVest) | NYC | NYC zoning | Not shown | 3D scenario massing, stacking charts | 3D zoning visualisation | Assemblage tools | Not published |
| Archonet LandWise | Maharashtra, India | DCPR 2034 / UDCPR / CDCPR | Inputs visible (DP, RR, height); no clause citations claimed | No massing found | No | No geometry UI found | Credits |
| Jitda | Korea | Korea: FAR/coverage, 정북일조, parking, building line | Source tag per figure + statute articles in manual | Yes (floor/section/3D mass, A3 PDF) | No context claim | Address-based cadastre | Free |
| Zisedai TOUCH&PLAN | Japan | Use zones, 斜線/日影/天空率, multi-zone parcels | Not per rule (patented DB) | Yes (3-min volume check, unit plans) | Shadow diagrams; context not claimed | Yes incl. multi-zone | Not published |
| ROOK2 / VCプロ | Japan | Japanese building codes in volume engine | Not per rule | Yes | No context claim | Yes (draw parcel) | Not published |
| VU.CITY | London + 25 cities | None (context platform) | n/a | No massing engine | Best-in-class: ±15 cm city model, protected views, daylight/rights of light | n/a | Not published |
| Hypar | Global | Custom functions per firm | n/a | Yes (space planning pivot) | Address→3D context + terrain | Sketch polygon | Free/Personal/Studio |
| Cove.tool (Vitras) | US | Zoning studies module | Research summary, not per-value cited | Pivot to consulting + internal AI | n/a | n/a | Consulting |
| Delve (Sidewalk Labs) | Retired (absorbed into Google 2021) | None | None | Urban-scale ML options | Plans only | n/a | — |
| UrbanFootprint | US (LightBox since 2025) | Parcel/land-use/climate data | No | No | Maps | n/a | Enterprise |
| LandTech LandInsight | UK | Planning constraints (flood, heritage, ecology, infra) | No | No massing | Overlay maps | Yes (parcel search) | From ~£150/mo Pro |
| Zonda | US housing | Market data only | n/a | No | Maps | n/a | Enterprise |
| Gridics | US municipalities | Digitized municipal codes; parcel zoning API | Zoning data w/ capacity, setbacks | No consumer massing | Municipal 3D maps (MuniMap) | n/a | Municipal |
| CityBldr | US (west coast) | Zoning/land data for site search | No | No | Maps | n/a | Enterprise |
| Skema | Global | None | n/a | Yes (catalog reuse) | No context claim | n/a | Free/Team/Enterprise |
| Digital Blue Foam | Global (cities, campuses) | City-scale analytics | "Traceable to source" (unspecified) | Scenarios, not plot envelopes | Urban 3D | n/a | Not published |
| Modelur | Global (SketchUp) | User-set requirements | n/a | Metric feedback only | SketchUp context | Yes | Free + €74–149/seat/mo |
| Finch3D | Global (BIM plugins) | Firm standards, no codes | n/a | Yes, w/ constraints | BIM context | n/a | Not published |
| Arcol | Global | None | n/a | Yes (buildings/parking) | Minimal | n/a | Not published |
| Qbiq | Global | None (interior test fits) | n/a | Interior layouts | n/a | n/a | Subscription |
| Algoma | US land developers | Code section per limit (density, lot size, height, setbacks) | "Code section behind every limit" — depth unverified | AI renderings from site plan | Own site renderings | Large parcels | Not published |
| CivilGrid | US | n/a (subsurface data vendor) | ASCE 38-22 chain of custody | n/a | n/a | n/a | Data service |
| Zoneomics | US + Canada (data vendor) | Zoning data API; 3D Envelope for Forma | Zoning dataset license | Generates envelopes | Consumed by Forma/Snaptrude | n/a | API licensing |
| Ray101 | Bangkok | BMA plan 2556 FAR/OSR tables + zone color check | No (just code tables) | No | No | No (area input) | Free |
| BMA "Check ผังเมือง กทม." | Bangkok | Official zone color + 500 m BTS zone check | Official map, not per-value clauses | No | No | No | Free (official app) |
| PINUP | Thailand | Claims zoning/building-code automation | [UNVERIFIED — LinkedIn only] | Unknown | Unknown | Unknown | Unknown |

TOD = could not determine. n/a = not applicable.

---

## Products

### TestFit

- Generative feasibility for building types (multi-family, parking, industrial, hospitality): sketch a site, get optimized massing and parking with yield counts. Sold to developers, architects, GCs. Urban Planner $75/user/mo; Parking Solver $195/user/mo; Building Solver custom [PRIMARY:https://www.testfit.io/pricing].
- Zoning: none encoded. "Create a zoning profile from built-in zoning data like FAR, dwelling units per acre, parking ratio" = user-entered parameters [PRIMARY:https://www.testfit.io/product/site-solver]. No citations.
- Massing: yes, core feature; interactive iteration, not a fixed N options. Arbitrary site polylines supported.
- 3D context: user-imported; no auto city context, no street view found.
- Not doing: no jurisdiction knowledge, no compliance reporting — zoning correctness is the user's job.

### Autodesk Forma (formerly Spacemaker)

- Cloud site planning/feasibility for architects, planners, developers: explore sites, compare massing, test environmental performance in real 3D context. Subscription via Autodesk [PRIMARY:https://www.autodesk.com/blogs/design-with-forma/what-is-forma-site-design/].
- Zoning: no built-in rule engine. Users define "Constraints" (max volumetric space) manually — beta Mar 2023 [PRIMARY:https://forums.autodesk.com/t5/forma-for-design-forum/constraints-added-to-autodesk-forma-projects-beta-design-with/td-p/11833713]. Since Aug 2024, "3D Envelope by Zoneomics" extension auto-generates zoning envelopes for US/Canada cities [PRIMARY:https://www.autodesk.com/blogs/design-with-forma/autodesk-and-zoneomics-partner-to-bring-zoning-responsive-building-envelopes-to-forma/]. No clause-level citations.
- Massing: yes, generative core. 3D context: real terrain/buildings/roads via Data Marketplace (free + paid); no eye-level street view claim found.
- Not doing: rule verification/reporting left to users; zoning depth US/CA only.

### Giraffe

- Australian (Sydney-founded) development feasibility platform: qualify sites, geometric massing, scenario modelling on a data-rich map. Layers: zoning, ownership, flood plains, infrastructure, demographics ("tens of thousands of data layers", many licensed); "fully configurable engines that encode your building standards, setback rules…" [PRIMARY:https://www.giraffe.build/, https://www.giraffe.build/generative-design/, https://www.giraffe.build/site-analysis/].
- Citations: not per-rule legal citations; rules are consultant/user-authored configurations.
- Massing: yes, generative design + scenario testing (their claim: "20 scenarios in the time others analyse one").
- 3D: 2D/3D map modes [PRIMARY KB:https://intercom.help/giraffe-knowledgebase/en/articles/11564476-map-tools]; eye-level street view not found.
- Pricing: not published.

### Archistar

- Australian AI property platform: address → site summary (zoning, setbacks, overlays, risk), generative concept design, development assessment. "25,000+ data sources"; Free / A$95 / A$345 / A$595 per month [PRIMARY:https://www.archistar.ai/property-platform/].
- Rules: researched, normalised and documented per council — hand-entered from official sources, not scraped on the fly [PRIMARY:https://www.archistar.ai/faq/].
- Citations: AI PreCheck "Each finding lists the rule, the clause reference, the measured value, and the required value" [PRIMARY:https://www.archistar.ai/aiprecheck/industry-certifiers/].
- Non-zoning layers: flood, bushfire, heritage overlays [PRIMARY:https://www.archistar.ai/property-platform/].
- Street view: not found. Irregular plots: TOD.

### Deepblocks

- Zoning-driven site selection (AIM) + feasibility (DEV) for US cities: drop a pin → zoning yields, instant 3D massing, financial model. From $99.99/mo [PRIMARY:https://deepblocks.com/pricing]. ~300 US cities digitized; request a city → live in 0–3 business days [PRIMARY:https://deepblocks.com/].
- Citations: "zoning rules linked directly to their ordinance sources" [SECONDARY LinkedIn only:https://linkedin.com/company/deepblocks — UI not verifiable without login]. Separate $28 zoning reports (2023) [PRIMARY blog].
- 3D context, street view: no claims found. Irregular plots: not stated.

### RunEnvelope (runenvelope.com)

- THE citation benchmark. On-demand architect-grade NYC zoning study for any lot/assemblage; every legal scenario, every floor drawn, "every constraint cited to the Zoning Resolution". Sold to developers, brokers, architects, owners, appraisers, lenders. Free check; $149–499 per report (by buildable SF); Pro $4,990/yr [PRIMARY:https://runenvelope.com/].
- Scope: NYC five boroughs only. FAR, height, yards, setbacks, sky-exposure plane, City of Yes/UAP, MIH, 421-a, special districts, BC Ch.5 [PRIMARY:https://runenvelope.com/zoning-reports].
- Citations: "ZR citations on every claim", full citation table [PRIMARY landing]. Published accuracy: median 0.6% FAR gap vs DOB-approved filings across 858k lots; releases that score lower cannot ship [PRIMARY:https://runenvelope.com/accuracy].
- Unusable-area insight: "Hold a rule to see what it costs" — each constraint's floor-area cost, stackable; "yard geometry is the difference between the surveyed lot and the computed footprint" [PRIMARY landing].
- 3D: interactive massing of the proposal; surrounding context and street view NOT claimed.
- Irregular plots: yes — per-edge yard classification, split-zoned parcels, assemblages [PRIMARY landing].
- Not doing: non-NYC, non-zoning constraints (geotech/utilities) unclaimed; per-lot reports, not a city-search product.

### Plotwise (plotwise-ashy.vercel.app · github.com/kunalgoesbyken/plotwise)

- THE most direct competitor: a live Bangkok tool. Their sentence: "See what a Bangkok plot can hold before you buy it: the floor area the rules allow, concept designs in 3D, what is left to check and a rough first cost." Free, MIT, open source, built with an AI coding agent, live late 2026 [PRIMARY:README].
- Scope: brown zone (ย.9) of Bangkok Comprehensive Plan B.E. 2556 for condominiums, offices, hotels. Dubai (affection-plan limits, entered, marked unverified), Mumbai (draft DCPR 2034), custom. Zone gate: results HELD for plots outside/astride the brown zone [PRIMARY:README].
- Rules provenance — the strongest found anywhere: values compiled by a deterministic tool from official PDF page/line pointers; each value keeps page, line and Thai quote; 11 ambiguous-law questions stay open (engine refuses to run) until a person records a decision; no AI at runtime; >1,000 tests [PRIMARY:README].
- Massing: 3 designs (podium-tower, slab, low-rise) grown storey-by-storey until FAR/envelope stops them; tiered envelopes (ordinary vs high-rise). Rules tab: "step through the setbacks and the road-height rule and watch each carve the allowed shape in 3D" [PRIMARY:README].
- 3D context: real OSM buildings/roads via Overpass + React Three Fiber. NO eye-level street view. OSM heights exist for ~1/3 of central Bangkok buildings [PRIMARY:README].
- Irregular plots: draw, paste coords, KML/GeoJSON/DXF import, UTM reprojection [PRIMARY].
- "To check" list: items data cannot confirm (road widths, continuity, planned widenings), each with who signs off [PRIMARY].
- Not doing (their known-limits table): one zone; BMA live layer answers only from Thai networks (dated snapshot fallback); road widths estimated; finance partly unsourced; no geotech/utilities/flood; no street view.

### Plotlogic (plotlogic.dev)

- "A rule-based development platform that turns land data, zoning rules and developer requirements into building configurations, capacity calculations and development decisions, starting with Dubai." [PRIMARY:https://plotlogic.dev/].
- Rules: Dubai Building Code held "clause by clause in a register that says what the engine does with it" (applied / not assessed / not applicable); UAE Fire & Life Safety Code 2018 Ch.3 transcribed, nothing applied yet [PRIMARY].
- Traceability: "every number shows its source" = the ARITHMETIC (e.g. governing capacity = min(band A,B,C) with per-band formulas). Affection-plan limits cited to the sheet. Not statute-cited per computed value.
- Massing: envelope + tower plate; three capacity bands (regulatory FAR, geometric envelope, parking capacity) — governing = smallest, "never an average" [PRIMARY].
- Parking: bays, aisles, ramp placed bay-by-bay [PRIMARY:https://plotlogic.dev/parking].
- 3D: the building in 3D; NO surrounding context or street view.
- Explicitly does NOT (published "Limits" list — rare candour): no building design; no life-safety checks (listed "deferred" in every output); no "realistically achievable" band (field absent from schema); refuses to compute until a person declares parking-in-FAR treatment (no default); no costs/prices/returns (not financial feasibility); cannot read scanned affection plans; does not replace a professional (records reviewer name/licence, cannot verify) [PRIMARY].

### Snaptrude

- Cloud BIM design tool with an AI research layer. Site Analysis sheet (site area, zoning, FAR, setbacks) written by AI analysis, editable by hand, kept in sync with the model and used to create a buildable envelope [PRIMARY:https://help.snaptrude.com/en/articles/17764774-site-analysis-sheet].
- US rules: values pulled from official government sources via live web search + Zoneomics integration (release 3.48.0, Mar 2026) [PRIMARY:https://www.snaptrude.com/product-releases/3-48-0].
- Citations: Research Agent "answers building code, regulation, and design standards questions with specific numbers, source citations, and project-relevant context" [PRIMARY:https://www.snaptrude.com/blog/ai-research-agent-building-codes]. This is chat-style citation support, not a per-value compiled rule pack.
- Pricing: Free (200 credits once), Pro (400 credits/mo), Max (1,000 credits/seat/mo) [PRIMARY:https://www.snaptrude.com/pricing].
- Not doing: no street view claim found; rule depth US-first; EU/Asia unverified.

### Envelope.city → "Envelope" by TitleVest

- NYC 3D zoning visualisation: 3D scenario massing, assemblage tools, feasibility modelling, site search, zoning analysis, stacking charts [PRIMARY:https://www.titlevest.com/public/HTML/envelope.html]. Origin: Spaces.ai's Envelope.city product (2019 Medium post) [SECONDARY:https://medium.com/envelopecity/envelope-the-origin-story-e70f56a598aa]. Pricing not published. No per-claim citation evidence found.

### Archonet LandWise

- Maharashtra (India) feasibility engine "built on DCPR 2034, UDCPR and CDCPR": scheme comparison (33(11), 33(7B)…), FSI by tranche (basic, premium, TDR, additional), approval-cost line items, scenario sensitivity. Credit-based [PRIMARY:https://archonet.in/landwise].
- "Checked against DCPR 2034" but no clause-level citations per number claimed; inputs (DP remarks, RR rate, permissible height) shown next to results.
- No automatic massing, no 3D context, no street view, no plot-polygon geometry UI found on the product page.

### Jitda (jitda.app — Korea)

- Free: input an address → buildable scale (FAR/coverage, north-side sun setback plane 정북일조, parking count, building line) → floor count, GFA, dwelling count, and site-plan/section/3D-mass drawings as A3 PDF [PRIMARY:https://jitda.app/].
- Provenance: "모르는 값은 채우지 않습니다" — every figure tagged with its source: public-data live lookup, cache, estimate, or user input [PRIMARY:https://jitda.app/].
- Statute grounding in the manual: 국토계획법 시행령 제84·85조 (coverage/FAR), 건축법 제61조·시행령 제86조 (north sun) with exemptions [PRIMARY:https://www.exitwise.io/manual/analytics/dev-capacity].
- "What decided the scale (FAR/sun/height)" is displayed. No neighbour-context 3D, no street view claims.
- Korean sibling: Workjigs coverage/FAR calculator + building-code review [PRIMARY:https://workjigs.com/ko/architecture/site-massing-check/].

### Zisedai TOUCH&PLAN (Japan)

- Automatically fetches regulation information for a site (use zone, sloped-plane restrictions 斜線制限, shadow regulation 日影, sky factor 天空率) incl. parcels spanning multiple use zones (patented DB); 3-minute volume check; terraced massing accounting for slope lines, multi-side roads, Tokyo safety-ordinance window setbacks; floor-by-floor unit plans with equal-time shadow diagrams [PRIMARY:https://zised.ai/touch-plan]. Sold to real-estate/proptech firms. No per-rule citation claim found.

### ROOK2 / ROOK S and VCプロ (Japan)

- ROOK2: draw the parcel → building volume auto-computed honoring slope-line/shadow/sky rules → building auto-generated from the volume [PRIMARY:https://www.cstnet.co.jp/archi/products/rook/architects.html]. VCプロ: AI drafts a volume drawing in ~15 seconds [PRIMARY:https://tsukuru-ai.co.jp/vc-pro]. All sales-support/design-aid tools; no legal citations per value; no city-context 3D claims.

### VU.CITY

- Context platform, not a rule engine. Survey-accurate 3D London model (±15 cm buildings/trees/terrain, includes consented and under-construction future buildings), trusted by 85% of London boroughs and the GLA [PRIMARY:https://www.vu.city/coverage/london].
- Beyond-zoning constraints: daylight/sunlight, rights of light, protected views visualised, microclimate simulation [PRIMARY:https://www.vu.city/microclimate, https://www.vu.city/features/protected-views].
- No zoning FAR/envelope computation; no massing generation; no street-level first-person mode is promoted (the product is fly-through city model). Enterprise pricing, not published.

### Hypar

- Cloud design automation, pivoted to space planning (Hypar 2.0, late 2024) [SECONDARY:https://aecmag.com/features/hypar-2-0/]. Site functions: address → 3D building/topography context, Site By Sketch polygons, sun path [PRIMARY:https://docs.hypar.io/859ecf24f7254baab3c33da9b7b015d8].
- Zoning: none built in; firms encode their own functions ("firms with enough repeatable jurisdictions to justify encoding zoning and design logic into reusable functions" [REVIEW-ONLY:https://www.nomic.ai/compare/best-ai-for-site-analysis]). Pricing: Personal free (3 projects), Professional, Studio [PRIMARY:https://hypar.io/pricing].

### Cove.tool (Vitras.ai)

- Software → consulting pivot. 2024: Vitras.ai internal AI platform with modules for zoning studies, cost estimating, energy benchmarking, climate analysis [PRIMARY:https://cove.inc/products/vitras-ai/, SECONDARY:https://www.businesswire.com/news/home/20240606180868/en/]. 2026 blog: AI zoning analysis for developers described as cove-internal research [PRIMARY:https://cove.inc/blog/how-ai-is-changing-zoning-research-for-real-estate-developers/]. No self-serve zoning product with citations verifiable.

### Delve (Sidewalk Labs)

- Urban-scale generative design (blocks/districts), retired: Sidewalk Labs absorbed into Google Dec 2021 [SECONDARY:https://en.wikipedia.org/wiki/Sidewalk_Labs]. Never did per-plot legal envelopes or citations. Listed for completeness.

### UrbanFootprint

- Parcel/land-use/climate/resilience analytics; acquired by LightBox June 2025; now CRE location-intelligence data, not a massing/feasibility tool [PRIMARY:https://www.lightboxre.com/news/lightbox-acquires-urbanfootprint-expanding-market-leading-location-intelligence-with-climate-infrastructure-demographic-data].

### LandTech LandInsight

- UK land sourcing: consolidates ownership, planning and property data; constraint mapping overlays (flood, heritage, ecology, infrastructure boundaries) [PRIMARY:https://land.tech/assess-sites/planning-constraints]. Planning Policy data England & Wales (significant constraints, allocations, agricultural land classification) [PRIMARY:https://land.tech/landtech-datasets]. AtkinsRéalis integration for enhanced utility reports [PRIMARY:https://land.tech/ecosystem/atkinsrealis]. Pro £150/mo ex VAT [SECONDARY, competitor comparison page:https://sitelens.co.uk/compare/landinsight/]. No massing, no citations-per-rule (it maps constraints, does not compute envelopes).
- Name-collision note: an unrelated UK firm "SiteLens" (sitelens.co.uk) sells planning-stage construction leads from £0–£39/mo Pro [PRIMARY:https://sitelens.co.uk/about/].

### Parafin

- Hotel site acquisition: enter location + site boundary + brand → thousands of candidate designs in <60 s, budgets, pro formas; fine-tuned on 40+ brand prototypes (Hilton approves submissions in <48 h) [PRIMARY:https://parafin.ai/]. Zoning is user-adjustable input, not a rule engine [PRIMARY:https://help.parafin.ai/working-with-projects/generating-designs]. No legal citations, no street view.

### Zonda

- US homebuilding data: 100+ datasets, market conditions, lot-level detail; Enterprise SaaS [PRIMARY:https://zondahome.com/data-solutions/]. No envelope/massing/rule engine.

### Gridics

- Sells digitized zoning TO municipalities: code digitization in ≤6 weeks (CodeHUB), 3D interactive zoning maps (MuniMap), self-service portals; "world's first 3D zoning code platform" with City of Miami, 2017 [PRIMARY:https://gridics.com/government-solutions/, https://gridics.com/news/city-miami-adopt-worlds-first-3d-zoning-code-platform/]. Parcel-level zoning data API (development capacity, setbacks, allowed uses) for other vendors [PRIMARY:https://gridics.com/zoning-data-api/]. Not a consumer/developer feasibility product.

### CityBldr

- US site search + CRM: "1,000x sites identified, 50x faster workflow", built-in CRM; sold to large owners (Essex Property Trust) [PRIMARY:https://citybldr.com/]. No massing found.

### Skema

- Reuse-based generative design: capture firm's prior projects → new layouts in browser → Revit sync [PRIMARY:https://www.skema.ai/]. Freemium [PRIMARY:https://www.skema.ai/pricing]. No zoning rule content.

### Digital Blue Foam

- AI city planning: scenarios from spatial data, ranked on infrastructure/ROI/liveability "traceable to source"; smart cities, masterplans, campuses, data centres; DBF Mass for site-to-feasibility [PRIMARY:https://www.digitalbluefoam.com/, https://www.digitalbluefoam.com/dbfmass]. City-scale analytics, not per-plot legal envelopes; "traceability" content unspecified.

### Modelur

- SketchUp urban-design plugin: mass buildings, live metric feedback vs user-set requirements, Excel sync; local storage [PRIMARY:https://modelur.com/]. Free non-commercial; €74–149/seat/mo commercial [PRIMARY:https://modelur.com/pricing/]. Rules are the user's numbers.

### Finch3D

- Design-time agent plugging into Revit/Rhino/Archicad/Forma: encode firm standards, generate options, feedback loops [PRIMARY:https://www.finch3d.com/product, https://docs.finch3d.com/docs/massing-editor]. No jurisdiction rule engine.

### Arcol

- Generative BIM for buildings and parking with real-time metrics [PRIMARY:https://arcol.io/]. No zoning database.

### Qbiq

- Interior tenant test fits from uploaded floor plans → renders, tours, Revit/CAD [PRIMARY:https://www.qbiq.ai/]. Not plot-level feasibility; checked because listed.

### Algoma

- US land-developer site selection: natural-language search ("20-plus-acre parcels zoned residential near sewer…"); "Every layer measured against the gross — wetlands, floodplain, utilities, slopes, soils, easements and more, each with its acreage"; code section behind every limit (density, lot size, height, setbacks); "what the site holds by product type, with the limiting factor named"; AI renderings from the site plan [PRIMARY:https://www.algoma.co/solutions/land-developers]. Closest to a literal "unusable area per cause" ledger found, at 20+ acre scale. Not a city-context 3D massing tool; citation depth unverified; pricing unpublished.

### CivilGrid

- Subsurface utility data + land rights + environmental + geotechnical, sourced from 100,000+ owners, ASCE 38-22 QL-D chain-of-custody [PRIMARY:https://www.civilgrid.com/product/data]. A data service for engineers, not a feasibility SaaS; evidence that buried-utility data CAN be assembled commercially (US).

### Zoneomics

- The zoning-data vendor behind Forma's 3D Envelope and Snaptrude's site analysis: zoning/land-use/building-control data for US + Canada via APIs [PRIMARY:https://www.zoneomics.com/product/api]; "3D Envelope" app auto-generates envelopes from zoning data in Forma [PRIMARY:https://apps.autodesk.com/SPCMKR/en/Detail/HelpDoc?appId=2786174779633612576&appLang=en&os=Web]. US/Canada only.

### Ray101 (Bangkok)

- Free Thai web calculator: pick the BMA Comprehensive Plan 2556 zone code + land area → FAR, OSR, buildable area; also map-click zone color check [PRIMARY:https://ray101.com/ray101-house-designs-program1a-3]. Proves pre-digital-era demand but: no envelope geometry, no massing, no 3D, no citations beyond the code table, no street view.

### BMA "Check ผังเมือง กทม." app

- Official Bangkok zoning checker: zone color vs Comprehensive Plan 2556, 500 m station-area checks, related ministerial regulations [SECONDARY:https://cityplangis.bangkok.go.th/cpdPortal/index.php/news_220223-002/]. Reference-grade official lookup; not a feasibility/massing tool.

### PINUP (Thailand)

- Thai startup (founded 2025, 6 people; won Hylife Hackathon 2025 PropTech track): "building Thailand's first intelligent platform that simplifies and automates zoning and building code analysis" [SECONDARY, LinkedIn only:https://linkedin.com/company/pinup-architecture-and-real-estate-developers]. No product site, pricing, or feature verification possible — treat as [UNVERIFIED] signal of local intent.

### Regional notes: Vietnam / Indonesia / Philippines / Singapore / Hong Kong / Gulf / Brazil

- Vietnam/Indonesia/Philippines: NO commercial plot-feasibility SaaS found. Only academic work (Philippine NBC compliance-check research in BIM, UP Diliman journal [SECONDARY:https://www.journals.upd.edu.ph/index.php/muhon/article/view/8564]) and law-firm code guides (Legal500 Vietnam piece).
- Singapore: URA has in-house government tools (ePlanner: buffer/sunshade/line-of-sight/3D site simulation for planners) [PRIMARY:https://www.ura.gov.sg/land-planning/planning-strategies/smart-planning/]; envelope-control GUIDELINES exist for landed housing [PRIMARY:https://www.ura.gov.sg/guidelines/development-control/...] and CORENET X for submissions — but no developer-facing envelope/massing SaaS found.
- Hong Kong: only government practice notes (JPN4 PR/GFA) and internal government 3D tools found; no commercial tool.
- Gulf: Plotlogic (Dubai) and Delta Flow (Saudi: code-aware generative design, permit-checking against Saudi guidelines, parcel intake + zoning envelope "automated") [PRIMARY:https://delta-flow.ai/], Munasek (Saudi, real-estate dev system) [PRIMARY:https://www.munasek.com/en], VitruAI MENA [PRIMARY:https://vitruai.com/region/mena/]. Depth of citations unverified for Delta Flow/Munasek.
- Brazil: territorial-intelligence SaaS cluster — Urbit (zoning/legislation, environmental restrictions, heritage, infrastructure, fiscal lots, demographics → SaaS/API/MCP) [PRIMARY:https://urbit.com.br/], Dataland Urban (unified constructability-risk-restrictions report) [PRIMARY:https://lp.dataland.ai/urban], Urbia, Arqgen [PRIMARY:https://www.urbia.com.br/, https://arqgen.com.br/]. None shown to do automatic massing or cited 3D envelopes.

---

## Five answers

### 1. Who tells the user WHY a number is what it is, with a traceable citation?

Yes — four products, in descending strength:

1. **RunEnvelope** (NYC): "ZR citations on every claim", full citation table, bespoke overlay handling; plus a published accuracy audit against 858k DOB-approved filings (median 0.6% FAR gap) — the only vendor that benchmarks its numbers against real approvals [PRIMARY:https://runenvelope.com/, https://runenvelope.com/accuracy].
2. **Plotwise** (Bangkok): every rule value compiled by a deterministic tool from official gazette PDFs with page + line + Thai quote; ambiguous readings stay open until a human decides (11 recorded questions); no AI at runtime [PRIMARY:README]. This is the model to copy for Bangkok.
3. **Archistar AI PreCheck** (Australia): each finding lists rule, clause reference, measured value, required value [PRIMARY:https://www.archistar.ai/aiprecheck/industry-certifiers/].
4. **Snaptrude Research Agent** (US): citation-backed answers drawn from official sources inside the design tool [PRIMARY:https://www.snaptrude.com/blog/ai-research-agent-building-codes]. Lighter than 1–3: chat citations, not a compiled rule pack.

Partial/adjacent: Deepblocks "rules linked to ordinance sources" [SECONDARY LinkedIn only]; Jitda tags every figure's source-type and cites the governing statutes in its manual [PRIMARY:https://jitda.app/, https://www.exitwise.io/manual/analytics/dev-capacity]; Plotlogic gives formula-level arithmetic for every figure but does not claim statute citations per value [PRIMARY:https://plotlogic.dev/].

Everyone else (TestFit, Forma, Giraffe, Deepblocks UI, TestFit-style tools, Japan ROOK/Zisedai, Hypar) presents numbers as user config or flat values — no "why", no citation.

### 2. Who shows which part of a plot is unusable, and for what reason?

Nobody does a complete, cited, per-cause unusable-area ledger. Closest:

- **Algoma**: every layer (wetlands, floodplain, utilities, slopes, soils, easements) "measured against the gross, each with its acreage" — literal unusable-area accounting, but for 20+ acre US parcels, not city plots, and without per-claim legal citation [PRIMARY:https://www.algoma.co/solutions/land-developers].
- **RunEnvelope**: "hold a rule to see what it costs" — each constraint's floor-area subtract, stackable; "yard geometry is the difference between the surveyed lot and the computed footprint" [PRIMARY:https://runenvelope.com/].
- **Plotwise** (Bangkok): step through setbacks and the road-height rule and "watch each carve the allowed shape in 3D" — per-rule envelope subtraction visualised, cited [PRIMARY:README].
- **LandTech / Archistar / Giraffe**: constraint overlays (flood, heritage, ecology, bushfire, infrastructure) as map layers — you see WHERE, not the m² and not the arithmetic [PRIMARY:https://land.tech/assess-sites/planning-constraints, https://www.archistar.ai/property-platform/].

Gap: nobody combines per-cause area subtraction + legal citation + 3D carving in one ledger. Plotwise (carving+citation) and Algoma (per-cause areas) each hold one half.

### 3. Who surfaces constraints beyond zoning (soil, utilities, easements, flood, subsidence, views, overshadowing)?

- **Flood / environmental / heritage overlays**: LandTech (flood, heritage, ecology, infrastructure), Archistar (flood, bushfire, heritage), Giraffe (flood plains, infrastructure layers), Algoma (wetlands, floodplain) — all map layers, not envelope inputs [PRIMARYs above].
- **Buried utilities**: LandTech via AtkinsRéalis utility reports; CivilGrid sells subsurface utility + geotech data with ASCE 38-22 chain of custody (data service, US) [PRIMARY:https://www.civilgrid.com/product/data]. No competitor integrates utilities into the buildable envelope.
- **Soil / geotechnical**: only CivilGrid (raw data layer). No feasibility SaaS found that computes anything from soil data.
- **Easements / rights-of-way**: Algoma layers; elsewhere only as user-drawn geometry. Not automated anywhere found.
- **Subsidence**: NOT FOUND in any product.
- **Protected views / overshadowing / daylight**: VU.CITY is the leader — protected views visualised, daylight/sunlight, rights of light, microclimate, ±15 cm London model [PRIMARY:https://www.vu.city/features/protected-views, https://www.vu.city/microclimate]. Forma does solar studies; Japan's Zisedai shows 日影 shadow diagrams and Delve/Forma do basic overshadowing. None combine this with a cited zoning envelope.

### 4. Anything serving Thailand or Bangkok?

Yes — Bangkok is not empty, but the shelf is thin:

1. **Plotwise** — the real deal: Bangkok brown zone ย.9 (the same zone class as this project's reference profile: FAR 7, OSR 4.5%, MR55 setbacks, road-height rules) for condominiums, offices, hotels; compiled cited rules, 3 designs, 3D among real OSM buildings. BUT: one zone only — its zone gate HOLDS results for plots outside ย.9, road widths are estimates, no street view, open source without a company [PRIMARY:README].
2. **Ray101 FAR/OSR calculator** — basic color-code + FAR/OSR arithmetic [PRIMARY:https://ray101.com/ray101-house-designs-program1a-3].
3. **BMA "Check ผังเมือง กทม."** — official zone-color checker [SECONDARY:https://cityplangis.bangkok.go.th/...].
4. **PINUP** — Thai startup claiming zoning automation; hackathon winner; product unverifiable [SECONDARY LinkedIn only].
5. No foreign vendor covers Thailand: Forma/Zoneomics (US/CA), TestFit (user-entered), Archistar (AU), Deepblocks (US), RunEnvelope (NYC), Plotlogic (Dubai), LandWise (Maharashtra), Jitda (Korea), Zisedai/ROOK (Japan). SE Asia beyond Bangkok: nothing found anywhere.

### 5. The genuine white space

Defensible gaps, each with the evidence above:

1. **Eye-level street view + cited rule carving combined.** Nobody has both. RunEnvelope has citations but renders only its own massing; VU.CITY/Forma have real 3D context (VU.CITY even has survey-grade context and protected views) but no rule engine; Plotwise has citations + real OSM context in a fly-around 3D but no eye-level street view. The combination "street view of the proposal among real Bangkok façades with every constraint cited" does not exist in any product found.
2. **Bangkok zone coverage beyond ย.9.** Plotwise proves demand in the exact category, but its zone gate stops outside brown zone ย.9 — so a Silom/Bang Rak plot in a commercial zone (and the zone check itself) is open field, especially with the same compiled-citation discipline.
3. **Per-cause unusable-area ledger with citations.** Algoma has per-cause layers (no citations, no envelope), Plotwise has cited carving (no per-cause area table, no non-zoning layers). Nobody shows "these 1,240 m² are dead because of X (cited), those 300 m² because of Y (cited)" against a real code — the closest is RunEnvelope's rule-cost stacking (NYC only).
4. **Non-zoning site physics in the envelope.** Geotech/subsidence: absent everywhere; buried utilities: data vendors only, never in an envelope tool; protected views: London only (VU.CITY). A Bangkok tool adding BMA flood data + utility corridors + soil conditions as named, cited constraints would be first in its category, not just first in Bangkok.
5. **Published accuracy auditing.** Only RunEnvelope publishes measured accuracy against regulator-approved outcomes. Any competitor adopting this in Thailand (e.g. bench against approved EIA/new-building permits) would be category-leading and would convert a marketing claim into evidence.
6. **Whole-SEA region.** Vietnam, Indonesia, Philippines, Malaysia: no product found — only academic code-compliance research and law-firm guides. The first cited-rules envelope tool outside Thailand in the region would face no direct competitor.

## Could not verify

- Giraffe pricing and whether Giraffe/Archistar have an eye-level street view in 3D mode (not found in public docs).
- Deepblocks' ordinance citations in the actual UI (login wall; LinkedIn claim only).
- Envelope.city (TitleVest) pricing and current depth.
- PINUP: no product site found; only LinkedIn claims.
- Algoma pricing, jurisdictions, and the depth of its "code section" citations.
- DBF's "traceable to source" specifics.
- Delta Flow / Munasek rule-citation depth (marketing pages only).
- Plotwise's creator and commercial intent (open source, no company page).
- TestFit/Modelur/Finch3D irregular-plot handling was inferred from product copy, not hands-on use.
