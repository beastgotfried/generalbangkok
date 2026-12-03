# Competitor survey: plot feasibility screening tools

Status: IN PROGRESS. Written incrementally during research.

Scope: Software that screens a plot (zoning envelope, massing, rules) for a developer audience.
Survey date: 2026-12-03.
Method: web search, primary sources preferred (product sites, docs, pricing, help centres, release notes). Claims that come only from review sites are marked [REVIEW-ONLY].

Verification legend:
- [PRIMARY:url] — claim verified on the product's own site/docs.
- [SECONDARY:url] — partner/council/official announcement.
- [UNVERIFIED] — seen in search snippets/review sites only, not verified on a primary page.

---

## Comparison table

| Product | Market | Zoning rules encoded | Rule citations | Auto massing | 3D context / street view | Irregular plots | Pricing |
|---|---|---|---|---|---|---|---|
| TestFit | US, some intl | User-edited zoning profiles; built-in estimators | None found | Yes, iterative solver UI | 2D/3D massing context; no street view found | Yes (polylines) | $75–195/user/mo |
| RunEnvelope | NYC only | Full Zoning Resolution + overlays, automated | Yes — "ZR citations on every claim", citation table | Yes, scenarios per legal path | 3D massing model; no street view found | Yes — irregular, split-zone, assemblage | Free check; $149–499/report; Pro $4,990/yr |
| Plotwise | Bangkok (brown zone ย.9) + Dubai/Mumbai/custom | Compiled from gazette PDFs w/ page+line pointers | Yes — every value cites page & line, Thai quote | Yes, 3 designs (podium-tower, slab, low-rise) | 3D among real OSM buildings; no street view | Yes, drawn polygons | Free, open source |
| Autodesk Forma | Global | Manual constraints; Zoneomics ext. for US/CA envelopes | No legal citations found | Yes, generative | Real 3D context via Mapbox; no street view | TOD | Subscription |
| Giraffe | AU + US | AU planning data layers (licensed/data partners) | Not per-rule legal citations | Yes, configurable engines | 3D map layers | TOD | Subscription |
| Archistar | Australia | Licensed council planning controls, hand-normalised | Yes — "Each finding lists the rule, the clause reference, the measured value, and the required value" | Yes, generative design | 3D; street view TOD | TOD | Subscription |
| Deepblocks | US only | ~300 US cities digitized; "zoning rules linked directly to their ordinance sources" | Linked to ordinance sources | Yes, instant 3D massing | 3D; no street view | TOD | From $99.99/mo |

---

## Products

### TestFit

- One sentence: generative feasibility for building types (multi-family, parking, industrial, hospitality) — sketch a site, get optimized massing and parking layout with yield counts. Sold to developers, architects, GCs. Urban Planner $75/user/mo, Parking Solver $195/user/mo, Building Solver custom [PRIMARY:https://www.testfit.io/pricing].
- Jurisdictions/zoning: no jurisdiction-encoded zoning. "Create a zoning profile from built-in zoning data like FAR, dwelling units per acre, parking ratio" — i.e. user-entered parameters, no code database [PRIMARY:https://www.testfit.io/product/site-solver].
- Citations: none — parameters are user-input.
- Massing: yes, core feature ("generative design"), iterates many options interactively; not a fixed "N options".
- 3D context: 2D/3D site models; user imports context, not auto-loaded city context. No street view found.
- Irregular plots: yes, arbitrary site polylines.
- Not doing: no legal rule knowledge, no compliance report; zoning correctness is the user's job.

### RunEnvelope (runenvelope.com)

- One sentence: on-demand, architect-grade NYC zoning study for any lot or assemblage — every legal scenario, every floor drawn, every claim cited to the Zoning Resolution — delivered as a 133-page-style live report. Audience: developers, brokers, architects, owners, appraisers, lenders. Free check; $149–499 per report by buildable SF; Pro $4,990/yr (10 reports/mo) [PRIMARY:https://runenvelope.com/, /pricing].
- Jurisdiction: NYC five boroughs ONLY. Full ZR engine: FAR, height, yards, setbacks, sky-exposure plane; City of Yes/UAP, MIH, 421-a, special districts, BC Chapter 5 [PRIMARY:https://runenvelope.com/zoning-reports].
- Rule provenance: hand-coded engine from the Zoning Resolution; accuracy published: median gap 0.6% FAR vs DOB approvals across 858k lots [PRIMARY:https://runenvelope.com/accuracy].
- Massing: yes, scenarios mechanically enumerated (Max Res, UAP, IH, Tower-on-Base, SRO...), floor plates drawn per storey, DXF/OBJ/GLB/IFC export.
- 3D context: interactive 3D massing model of the proposal; does NOT render surrounding city or street-level view (no claim found).
- Irregular plots: yes — per-edge yard classification, split-zoned parcels, assemblages [PRIMARY landing].
- Not doing (stated): not a city-wide site-search product; it is a per-lot report. No non-zoning constraints (geotech, utilities) claimed.

### Plotwise (plotwise-ashy.vercel.app, github.com/kunalgoesbyken/plotwise)

- THE most direct competitor found — a live Bangkok tool in the SAME product category. One sentence (their own): "See what a Bangkok plot can hold before you buy it: the floor area the rules allow, concept designs in 3D, what is left to check and a rough first cost." Free, open source (MIT) [PRIMARY:README].
- Scope: brown zone (ย.9) of Bangkok Comprehensive Plan B.E. 2556, for condominiums, offices, hotels. Also Dubai (affection-plan limits, user-entered, marked unverified), Mumbai (draft DCPR 2034), custom [PRIMARY:README].
- Rule provenance: strongest found. Rules compiled by a deterministic tool from official PDF page/line pointers; every value keeps its page, line and Thai quote; ambiguous-law questions stay unresolved (engine refuses to run) until a person records a decision. No AI at runtime; >1,000 tests [PRIMARY:README].
- Massing: yes — 3 genuine designs (podium-tower, slab, low-rise) grown storey by storey until FAR/envelope stops them; tiered envelopes (ordinary, high-rise) via clipper2-ts [PRIMARY:README].
- Real 3D context: yes — 3D scene among real OSM buildings and roads (MapLibre + React Three Fiber). NO eye-level street view [PRIMARY:README].
- Irregular plots: yes — drawn polygon, pasted coords, KML/GeoJSON/DXF import, UTM reprojection [PRIMARY:README].
- "To check" items: yes — things data cannot confirm (road widths, continuity, planned widenings) marked with who signs off [PRIMARY:README].
- Not doing (stated limits): one zone only; BMA layer verdict offline outside Thai networks (dated snapshot used); road widths estimated; building heights estimated; no geotech/utilities/flood; no street view.
- Publication: built with Claude Code; live demo Nov–Dec 2026; developer audience unclear (no company/pricing — appears to be an individual's open-source project) [PRIMARY:README, repo].


### Plotlogic (plotlogic.dev)

- One sentence (theirs): "A rule-based development platform that turns land data, zoning rules and developer requirements into building configurations, capacity calculations and development decisions, starting with Dubai." Read the affection plan or draw the plot; get envelope, GFA, parking laid bay by bay, A3 drawing set, DXF, glTF, spreadsheet [PRIMARY:https://plotlogic.dev/].
- Jurisdiction: Dubai only at launch. Dubai Building Code held "clause by clause in a register that says what the engine does with it" (applied / not assessed / not applicable). UAE Fire & Life Safety Code 2018 Ch.3 transcribed, nothing applied yet [PRIMARY:https://plotlogic.dev/].
- Rule provenance / citations: strong distinction to note — "Every number shows its source" means the ARITHMETIC (formula: min(band A,B,C), band formulas), not a statute citation. Affection-plan limits are cited to the sheet. No claim of clause-level legal citation per computed value.
- Massing: yes — envelope + tower plate, standing building in 3D; three capacity bands (regulatory FAR, geometric envelope, parking), governing = smallest [PRIMARY].
- 3D context: building in 3D; NO surrounding-city context or street view claimed.
- Irregular plots: draw or trace any polygon; boundary classification (road/neighbour/open space) per edge [PRIMARY].
- Not doing (their explicit list — unusual candour): no building design, no life-safety checks (listed "deferred" in every output), no "realistically achievable" band, refuses to compute parking-in-FAR until a person declares it, no cost/price/return (not a financial feasibility study), cannot read a scanned affection plan, does not replace a professional (records reviewer name/licence, no verification) [PRIMARY:https://plotlogic.dev/].

### Archonet LandWise (archonet.in)

- One sentence: regulation-aligned feasibility engine for Maharashtra land parcels — scheme comparison, FSI-by-tranche, approval costs — checked against DCPR 2034, UDCPR, CDCPR. Audience: developers/investors. Credit-based pricing (Quick Signal vs Deep Assessment) [PRIMARY:https://archonet.in/landwise].
- Jurisdiction: Maharashtra, India only.
- Citations: inputs visible (DP remarks, Ready Reckoner rate, permissible height sit next to the FSI statement); "checked against DCPR 2034" — but NO claim of clause-level citations per number found.
- Massing: NO automatic massing found; gives indicative floors (G+15). No 3D context or street view found on the product page.
- Irregular plots: plot + road width inputs; not showing polygon-level geometry on the page.
- Not doing: no 3D, no context rendering, no geotech; financial scenario testing (sensitivity) is core.

### Deepblocks

- One sentence: zoning-driven site selection (AIM) and feasibility studies (DEV) for any U.S. city — drop a pin, see zoning yields, instant 3D massing and a financial model together. Sold to developers/investors. From $99.99/mo per product, three monthly plans [PRIMARY:https://deepblocks.com/pricing].
- Jurisdictions: US only. "Request a city and it can be live within three business days" — parcel geometry, zoning controls, zoning yields, overlays; state-law pathways (Live Local Florida, SB-9 California) by request. ~300 U.S. cities digitized in a seven-year archive [PRIMARY:https://deepblocks.com/, https://deepblocks.com/blog/zoning-insights-unveiled-launching-in-126-cities].
- Rule provenance: "zoning rules linked directly to their ordinance sources" [SECONDARY, LinkedIn company page: https://linkedin.com/company/deepblocks — verify on product UI not possible without login]. Separate paid "zoning reports" at $28 each (2023 launch) [PRIMARY blog].
- Massing: yes, "instant 3D massing" next to the financial model [PRIMARY:https://deepblocks.com/dev].
- 3D context: live 3D sits beside the financial model; no street-level view mentioned. No claim of rendering real neighbouring buildings found.
- Irregular plots: not stated.
- Explicitly not doing: nothing notable found in docs yet. Non-US: out of scope by definition.

### Autodesk Forma (formerly Spacemaker)

- One sentence: cloud planning/feasibility platform for architects, planners, developers — explore sites, compare massing options, test environmental performance in real 3D context before detailed design [PRIMARY:https://www.autodesk.com/blogs/design-with-forma/what-is-forma-site-design/]. Subscription (AEC Collection / tokens); priced via Autodesk.
- Zoning: No built-in rule engine. Users define Constraints (max volumetric space, e.g. from zoning) manually — beta March 2023 [PRIMARY:https://forums.autodesk.com/t5/forma-for-design-forum/constraints-added-to-autodesk-forma-projects-beta-design-with/td-p/11833713]. August 2024: "3D Envelope by Zoneomics" extension auto-generates zoning-compliant envelopes for US/Canada cities from Zoneomics data [PRIMARY:https://www.autodesk.com/blogs/design-with-forma/autodesk-and-zoneomics-partner-to-bring-zoning-responsive-building-envelopes-to-forma/].
- Citations: none. Forma states the envelope is from zoning but does not promise clause-level citations.
- Massing: yes, core generative design engine, many options.
- 3D context: yes — real terrain, buildings, roads (free/paid datasets via Data Marketplace); no eye-level street view found.
- Irregular plots: handles arbitrary site boundaries (map canvas sketching, geojson import).
- Not doing: detailed planning-rule compliance reporting is left to partners/users; zoning depth only US/CA via Zoneomics.

---

## Five answers

1. Who explains WHY a number (traceable legal citation)?
   TODO
2. Who shows unusable parts of the plot and why?
   TODO
3. Who surfaces non-zoning site constraints (soil, utilities, easements, flood, subsidence, views, overshadowing)?
   TODO
4. Anything serving Thailand / Bangkok?
   TODO
5. White space?
   TODO
