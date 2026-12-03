# Peer teardown: seven Bangkok plot-feasibility repositories

Status: research report. A code teardown, not a README survey.
Date: 2026-12-03.
Method: each repository was cloned to /tmp/peer-teardown on 2026-12-03 and its source was read.
Scope: rule engines, geometry code, tests, data manifests, and decision documents. The UI was read to find motives.

Integrity statement: this report describes ideas, approaches, and techniques in our own words.
It copies no source code into our repository. Each repository's licence is recorded.
Our own tree was not used to store the clones.

## 1. Overview table

| Repo | Licence | Last commit | Commits | LOC | Unit test files | E2E | Offline rules | Zone model | Designs |
|---|---|---|---|---|---|---|---|---|---|
| plotwise (kunalgoesbyken) | MIT (file present) | 2026-12-03 | 304 | 36 013 | 98 | yes (Playwright) | no (Overpass API + ArcGIS, snapshot fallback) | area-share overlay, ArcGIS + committed snapshot cross-check | three typologies, dominance-ranked |
| general-machines-assignment (SparshSunilNaik) | none | 2026-12-03 | 61 | 18 270 | 17 | yes (Playwright e2e, acceptance, perf projects) | yes (baked corridor data; basemap falls back to plain style) | whole-polygon intersect with BMA GIS, 2 m boundary guard | three generators, independent checker |
| bangkok-plot-envelope (Arpit-Khandelwal) | none | 2026-11-20 | 54 | 29 612 | 93 | no | engine yes (498 zones, 190 stations, 28 964 buildings baked); map tiles need network | fixed ย.7 scope; outside zone shows zone name, no verdict | up to four variants with quantified distinctness thresholds |
| bangkok-zoning-feasibility-3D (Danish137) | none | 2026-11-22 | 11 | 7 603 | 7 | script (playwright-core) | engine yes (BMA GIS, stations baked); map tiles need network | area-share overlay over all 498 zones, 10 m boundary margin | two: max yield, open-space optimised |
| bkk-feasibility (lokeshrana9999) | none | 2026-11-20 | 46 | 19 596 | 24 | yes (Playwright, 7 spec files incl. findings regression) | yes (baked per-tile data, offline gazetteer, plain basemap) | majority-zone share; 31 ย.9 regions + other-zone naming | three: podium-tower, slab, courtyard |
| bangkok-plot-feasibility (Manav2209) | none | 2026-11-23 | 13 | 12 117 | 19 | yes (Playwright config) | yes (bundled licensed OSM extract basemap) | exact ย.7-21 BMA GIS polygon, whole-plot membership, sha256 provenance | bounded rectangle + courtyard search; honest one/two/none count |
| bangkok-massing (DevAgarwal2) | package.json says MIT, no file | 2026-11-25 | 5 | 2 364 | 0 | scripted Puppeteer demo, not a suite | yes (committed OSM XML) | user picks zone from a table of all 20 codes | two hand-shaped schemes |

Read note: five of the seven repositories carry no license file. GitHub terms then reserve the rights.
We may read them for research. We may not copy code from them. plotwise is MIT.
bangkok-massing claims MIT in its package.json but ships no LICENSE file.

## 2. plotwise (kunalgoesbyken)

The most complete repository. 304 commits, a Next.js app on Vercel, a landing page, and a money model.
Its region list holds Bangkok ย.9, Dubai, and Mumbai draft rules.

Distinctive mechanisms:

- **Rules compiled from the law, never typed.** A pointer file gives, for every numeric limit:
  source PDF, clause, page, line, and a token. A compile tool opens the PDF text layer and verifies
  that the token sits on that exact page and line. A wrong pointer stops the build; no pack is written.
  The compiled pack carries the Thai quote with every value. This is a stronger provenance loop than a
  research transcript, because CI enforces it. `tools/compile-pack.ts`, `tools/check-pack.ts`.
- **Open readings block the engine.** Eleven legal questions (for example `open-space-base`,
  `gfa-includes-parking`, `front-open-space`) hold candidate readings with citations.
  A question with `decision: null` makes the engine refuse to run. The tool also lists five
  `gaps` it does not compute: EIA, fire and services, coverage, the plan map and road list,
  and the large-building road condition.
- **Design ranking with tolerance.** The three typologies (podium-tower, slab, low-rise) are ranked
  on six measures: floor area, height, high-rise status, failing checks, manual checks, open space.
  A design within tolerance on every measure is `same-as` and is collapsed out of the display.
  One is `dominated` only when another leads on at least one measure and trails on none.
  The report states the exact better/worse differences. `sameDesignShare` is 2 % by default.
- **Zone by area share.** The plot is intersected with every covering zone polygon (ring sign
  handles holes); the tool reports the share per zone code, a sliver threshold assumption, and
  verdicts inside / outside / straddles / unknown with a reason. Results are held outside scope.
  A live ArcGIS answer is cross-checked against a committed snapshot (`as-of` / `live-differs`).
- **Purchase ceiling and cap breakdown.** The tool shows which limiter (FAR, building class, use,
  height, envelope) caps the design, and how much floor area each of the top two limiters costs.
  FAR purchase and bonus eligibility appear as labelled ceilings, never inside a compliant total.
- **Money.** A rough first cost with a source string on every unit value, and golden
  byte-identical snapshot tests over scenarios.
- **Assumption guard rails.** Every assumption carries an inline source string. Input guards
  refuse a plot over 1 km² or a FAR over 100 as typing slips.

Weaknesses: the context and zone lookups call network services at runtime (Overpass proxy with a
CDN cache, ArcGIS with a snapshot fallback). It is not offline like ours. The envelope steps the
road-height rule in at most eight tiers, not as a continuous plane.

## 3. general-machines-assignment (SparshSunilNaik)

Zone ย.10 around Sukhumvit. The repository reads like a worked evidence file.
`docs/DECISIONS.md` holds 29 legal decisions and 8 stack decisions, each with a reason and a
`revisit if`. `docs/RISKS.md` is a risk register with likelihood and impact ratings, and the
mitigation that the user actually sees.

Distinctive mechanisms:

- **Road width is an interval.** An indicative GIS width becomes [v − 1.5, v + 1.5] m with a source.
  Each rule is evaluated at its own worst case of the interval, because the road setback grows with
  width while the 2:1 plane loosens with width. A threshold inside the interval is UNRESOLVED,
  with a reason. A surveyed width, and a separately confirmed access route (`route-verified`),
  upgrade the status. Frontage verification does not verify the route.
- **Verification gates every PASS.** A check can PASS only when the rule comes from a primary
  source and every input is verified. The overall verdict is never stronger than its weakest check.
  This is a tested property: fuzzed plots may never produce a PASS from unverified inputs.
- **Independent checker.** The three generators (low-rise block, podium plus tower, stepped slab)
  output storey polygons. A separate checker re-derives every number from those polygons and the
  shared rule data, never from the generator. A generator bug therefore shows up as a failing
  check, not as a hidden assumption.
- **Two envelopes always.** Low-rise and high-rise regimes, because the 23 m / 10 000 m² threshold
  changes which rules apply. Both are shown. Two height measures: H_class for classification,
  H_top with parapet and plant for the 2:1 plane and the 9/15 m distances.
- **Property tests.** fast-check families of star-shaped, L and U plots assert: the envelope is
  inside the plot, high-rise footprints are monotone, floor areas add up, FAR holds, and
  unverified inputs never yield PASS. The assignment answers cite silent polygon-clipping errors
  that these tests caught.
- **Geometry choices.** polyclip-ts (exact rational arithmetic) with an exact fast path
  (Sutherland–Hodgman) for convex cases. Per-edge capsule bands with circumscribed arcs
  (the polygon never under-covers the true arc) for the envelope and inscribed arcs where the
  checker needs leniency.
- **Honest refusals.** FAR bonuses appear only as labelled what-if. Shadow studies are not offered,
  because neighbour heights are guesses. Estimated context buildings are drawn lighter.
  A plot over 2 zones, or within 2 m of a boundary, is flagged for manual review; FAR is not blended.

Weaknesses: the e2e suite has acceptance, e2e and perf projects but no findings-regression
specs of the kind bkk-feasibility ships. The demo plot is one site; the baked zone/context
extract is a corridor, not a study area file we could reuse.

## 4. bangkok-plot-envelope (Arpit-Khandelwal)

Scope: zone ย.7 around Bang Chak, condo and office. 93 unit test files. The geometry is the most
principled of the seven.

Distinctive mechanisms:

- **Exact roof surface.** The envelope roof is the true lower envelope of the road 2:1 planes and
  the cap. The code triangulates the footprint, cuts triangles along every road-edge line so each
  plane term is linear on each triangle, splits into convex cells of the lowest term, and lifts.
  The mesh is a closed solid with exact planar facets. A bad plane (unknown edge, non-finite
  slope) returns no envelope, so a rule error can never silently build taller.
- **Capsule setbacks with bounded error.** Every edge setback is a capsule (rectangle plus round
  ends). Arc segment count adapts so the circumscribed polygon overshoots the true arc by at most
  the stated tolerance; the shape is never smaller than the true set. Mesh and volume invariants
  hold in the adversarial `breaklist` suite, including independence from winding and start corner.
- **Design distinctness by construction.** (a) low-rise block; (b) high-rise at the largest legal
  yield, kept only when genuinely high-rise or extra-large; (c) a slender tower on about half the
  plate, kept only when it gains at least three storeys over (b); and, while fewer than two
  designs remain, open-ground variants at 0.6 / 0.75 / 0.9 plate shares. A design that fails its
  own checks is never offered, except in the labelled hypothetical mode when rules are off.
- **Warnings are allow-listed.** A passing design may carry a warning only from a fixed list of
  known site checks. The test suite enforces it: a new shortfall cannot slip through as a warning.
- **Evidence quality.** Rules are data with clause, source link, and confidence
  (verified / corroborated / assumption). The data manifest measures its own context height model:
  28 964 buildings from Overture plus Google Open Buildings 2.5D, a calibration report against
  191 ground-truth heights with per-band median errors, split-half checks, and explicit limits
  ("nothing here measures accuracy on the unmapped 99 %"). Road widths pre-fill from an estimate
  table; the user must confirm.
- **Input repair.** Out-of-range assumptions are clamped to sane minimums and each clamp is
  reported as a non-blocking problem, never silently.

Weaknesses: one zone only. The fixed ย.7 scope means the zone question is solved by refusal
(zone name, no verdict outside). No Playwright suite. Map tiles need a network.

## 5. bangkok-zoning-feasibility-3D (Danish137)

Zone ย.9 with the broadest automatic site detection of the seven. Vite + React + MapLibre +
Three.js, engine in a Web Worker, Cloudflare Pages Functions sharing the same engine.

Distinctive mechanisms:

- **Automatic zone, transit, and roads.** The bundled BMA GIS layer (498 zones, validated against
  the Gazette per the repo docs) is overlapped with the plot by area share; a 10 m boundary margin
  is flagged. 225 stations with platform geometry give a nearest-station card; qualification uses
  the farthest point of the plot (conservative), and `part within 500 m` is explicitly
  not qualifying with an explanation. Road edges are detected from OSM centrelines and given an
  estimated width from three signals (centreline offset, building-to-building clearance, road
  class range), always labelled EST until the user surveys them. The narrowest point on the route
  to the nearest arterial is traced for the MR 33 continuity question.
- **Published self-audit.** `docs/audit-findings.md` lists critical findings found by an
  independent audit and fixed, each with evidence: hard-coded pass values, an unsourced
  "verified zone" rectangle, open-space rules attributed to the wrong clause, a high-rise test at
  `>` 23 m instead of `≥` 23 m, per-edge instead of per-building class decisions, and a
  polygon-clipping crash (`Unable to complete output ring`) fixed with a deterministic
  snap-scale-rotate retry at micrometre scale and one-capsule-at-a-time subtraction. This is the
  most honest bug ledger of the seven.
- **Checklist honesty.** Compliance is measured on the actual storey polygons, not the generator's
  intent. Missing evidence shows UNVERIFIED, never PASS. EIA is INFO only and never drives a design.
- **Two designs.** A: maximum yield over all permissible building classes, naming the binding rule.
  B: ground footprint capped at about 60 % of A's, recovering floor area with height where the road
  allows. B is a constrained variant of the same generator, not a different typology.
- **Floor inspector.** Per-storey polygons and areas, a 2D plan of plot / buildable area /
  envelope / storey, a cutaway, and an area schedule that reconciles with the total.

Weaknesses: 11 commits, 7 test files; the two designs share one generator family. The engine is
solid but the repo is the smallest of the substantial ones.

## 6. bkk-feasibility (lokeshrana9999)

Zone ย.9. The most process-heavy repository: a public MCP server over the engine, an independent
legal oracle, and a break-it findings log.

Distinctive mechanisms:

- **Legal oracle with disagreement triage.** `oracle/` is a second, independent reading of the
  same source texts, written without looking at the engine, citing `file:line` for every clause
  row. `oracle/DISAGREEMENTS.md` logs every case where the engine is laxer, classified as
  engine bug, oracle bug, or legal ambiguity, with the fix commit and a regression test. A test
  allow-lists only the surviving engineering tolerance (1 mm on frontage). This process found
  real bugs: a 0.5 m gap wrongly opening the high-rise regime, the road-class gate checking only
  road width and not the 12/16 m frontage length, wider-road relief applied without its 60 m
  building-length condition, and missing not-assessed checker rows.
- **Numeric guarantees, stated and tested.** Integer-millimetre clipper2-ts; arc chord tolerance
  10 mm; every setback buffer cut 15 mm wider than the law as a safety margin, so chords and
  rounding can never bring a plate inside the legal distance; checker tolerance 1e-6 m, so a
  distance 0.5 mm short fails. A local harness measures the worst setback shortfall over 300 random
  plots: none after the fixes, 6.6 mm before, from compounding rounding. Floors are computed fresh
  from the base, never from the floor below, so rounding cannot accumulate.
- **Break-it findings.** `e2e/FINDINGS.md` is a run against the live site: 16 wrong-number and UX
  issues, each with a share-link hash to reproduce, expected versus actual, the cause, and a
  regression test. Includes a plot drawn over a public road evaluated as buildable land, and a
  plot 64 % in ย.10 evaluated with ย.9 rules. Fixed: the majority zone decides and other zones
  are named.
- **MCP server.** The same engine is exposed as a stateless read-only MCP endpoint with typed
  errors, a `shareLink` into the 3D app, and a test that the link alone reproduces each evaluation.
- **Three generators.** Tower on podium, slab along the frontage, courtyard block, each naming its
  binding constraint. The checker re-measures the output polygons with plain point-segment
  geometry and shoelace areas(no clipper). Rules it cannot compute are always not-assessed,
  never pass. Hotel room count input can refuse a hotel outright (cap 0 m² over 80 rooms without
  the qualifying road or station).

Weaknesses: no licence; the unbundled context data is per-zone tiles rather than a small fixture;
the UI is function over form.

## 7. bangkok-plot-feasibility (Manav2209)

Zone ย.7-21, the only pnpm/Turborepo monorepo among the peers (domain / rules / geometry / engine
web app). Its posture is closest to ours: research honesty first.

Distinctive mechanisms:

- **"Intentionally cannot return a legal feasibility pass."** The engine is a deterministic
  geometry experiment. Checks stay unresolved unless their inputs are verified. Passing design
  assumptions are labelled as allocated, not verified.
- **Exact authoritative zone polygon.** The real ย.7-21 GIS polygon with a manifest of sha256,
  byte length, and source. Whole-plot membership gates the study: outside or straddling is
  refused with the zone named. A 1 m boundary guard is declared an assumption, not accuracy.
- **Data provenance in CI.** Scripts validate the zone file hash, the context manifest, and
  public-source compliance before a build.
- **Road evidence discipline.** Road widths carry provenance and study confirmation. The UI says
  plainly that a map display width is never a legal road-width measurement.
- **Honest distinctness reporting.** The bounded search reports its outcome: two designs, one
  design, or none, with diagnostics such as "Only one distinct candidate was found under the
  bounded search" and "These inputs produce only one distinct massing". A rectangle search and a
  courtyard-void variant are the two families. It never pads a second design.
- **Extras ours lacks.** A parking layout and ramp checks (clause 99 rise, repeated transitions),
  fire-frontage checks, and dated imagery studies in the research set.

Weaknesses: the engine itself is visibly smaller than ours (uniform setback input, 1-30 floors,
a fixed research window); its strengths are the provenance process and the honesty posture.
13 commits, 19 test files plus a Playwright config.

## 8. bangkok-massing (DevAgarwal2)

The smallest. A static Astro app, 5 commits, 2 364 lines, no test suite (a scripted Puppeteer demo
walks the UI). It is a well-executed sketch, not a submission-quality product.

Good ideas at its scale:

- Every edge takes its own setback, so the envelope follows the real outline, with a health check
  and a documented fallback for concave outlines.
- Two schemes as distinct silhouettes: tower on podium (82 % podium plate, 36 % tower plate) and
  stepped terraces at 1 / 0.72 / 0.47 plate ratios, rounded to whole floors, never over entitlement.
- A live entitlement slider, an isometric envelope figure rendered from the same model, and PNG export.
- Honest approximations: the front setback is "roughly a third of the right-of-way", editable in
  the UI; side and rear are fixed and documented as such. Height caps only in ย.1/ย.2; commercial
  heights are an outcome of GFA, made visible.
- Fully offline with a committed OSM extract.

## 9. Direct answers

### 9.1 What they do that we do not do at all? Ranked by reviewer impact.

1. **Published bug ledgers.** Three peers publish the bugs their own audits found and fixed,
   with reproductions: bangkok-zoning-feasibility-3D `audit-findings.md` (seven critical or high
   legal findings, including hard-coded passes), bkk-feasibility `FINDINGS.md` (16 issues with
   share-link hashes), and the oracle disagreement triage with fix commits. We do not publish a
   finding ledger. This is the single biggest reviewer-impression gap.
2. **Automated verification of legal evidence.** plotwise compiles every rule value from a
   page/line/token pointer that CI re-checks against the PDF; wrong evidence stops the build.
   Our regulations transcript is not machine-checked.
3. **Automatic zone, station, and road detection with honest provenance** (bangkok-zoning-3D,
   general-machines, bkk-feasibility): area-share zone overlay with named other zones and
   boundary margins, station distances from platform geometry, per-edge road estimates with
   confidence that the user must confirm. We ask the user for the zone and road and verify
   nothing automatically.
4. **Measured context quality.** bangkok-plot-envelope calibrates its building-height model
   against ground truth and publishes per-band errors and limits. We do not measure ours.
5. **Road width as an interval with per-rule worst cases and an UNRESOLVED band**
   (general-machines). Our axes have no interval category.
6. **The access-route model of MR 33** (general-machines, bkk-feasibility, bangkok-zoning-3D):
   frontage length, road class, connector continuity, and a separate route confirmation.
7. **Independent re-checking.** general-machines, bangkok-plot-envelope, and bkk-feasibility
   re-measure the generated floors along a different code path.
8. **Parking** with podium/basement modes and ramp geometry (five of seven do this).
9. **A money model with fully sourced unit values** (plotwise), and a public MCP endpoint over
   the engine (bkk-feasibility).

### 9.2 Is any repo's plot geometry more robust than millimetre-snapped martinez booleans?

Proof-level findings (their guarantee, not ours):

- bkk-feasibility states and tests a distance guarantee we do not have: every setback buffer is
  cut 15 mm wider than the law, arcs are chording-approximated within 10 mm, the checker fails a
  distance 0.5 mm short, and a harness measures the worst shortfall over 300 random plots
  (none after fixes; 6.6 mm of compounded rounding before). Ours fixed a crash but documents no
  "never inside the legal distance" guarantee or harness.
- bangkok-plot-envelope proves, by construction and test, that setback capsules overshoot the
  true arc by at most a stated tolerance and never under-cover, and that envelope meshes meet
  volume and closedness invariants independent of winding and start corner.
- general-machines-assignment proves, by property test on fuzzed concave plots, that envelopes
  stay inside the plot, storeys are monotone, and areas reconcile. Its polyclip-ts path
  (exact arithmetic) differs from martinez; it adds an exact convex fast path to bound the cost.

SUSPECTED (needs an experiment to settle): clipper2-ts is faster and less degenerate than
martinez for our workload. Three peers chose it; none published a head-to-head against martinez.
Our crash was martinez-specific ("Unable to complete output ring" on near-coincident input), and
bangkok-zoning-3D documents the same martinez failure mode. Experiment: port one envelope cut
and the scheme generation to clipper2-ts behind the domain interface, then run our 143 unit
tests plus a new 300-random-plot distance-deficit harness and compare time, crash rate, and
worst shortfall on both libraries.

Related: bkk-feasibility computes every floor fresh from the base footprint (no compounding).
We should verify our nested plates do the same (they appear to, by design). Flag, do not assume.

### 9.3 How each decides the zone and FAR/OSR, and offline status.

- plotwise: ArcGIS feature query per plot with a committed snapshot fallback and live/snapshot
  cross-check; area share per covered zone; straddles hold results. Not offline (Overpass and
  ArcGIS at runtime; heavy caching).
- general-machines-assignment: whole-polygon intersect with baked BMA GIS; >1 zone or within 2 m
  of a boundary flags manual review; FAR not blended. Offline for all rules.
- bangkok-plot-envelope: fixed ย.7; outside zone shows the zone name and no verdict.
  Offline engine; tiles need network.
- bangkok-zoning-feasibility-3D: baked 498-zone GIS, area share, 10 m margin; UNVERIFIED when
  data is absent, FAIL outside a conservative Bangkok box. Offline engine; tiles need network.
- bkk-feasibility: baked 31 ย.9 regions plus other-zone polygons; majority share decides and
  other zones are named (fix of F03). Offline rules; plain basemap fallback.
- bangkok-plot-feasibility: exact ย.7-21 polygon, whole-plot membership, sha256-provenanced.
  Fully offline (bundled basemap).
- bangkok-massing: user picks a zone from a hard-coded table of all 20 codes. Fully offline.

Our model: user inputs the zone; rules profiles are reference data. On the offline axis only
bangkok-massing and bangkok-plot-feasibility match us; we remain the only one with a committed
context fixture and zero runtime network calls at all, which we keep.

### 9.4 Who generates genuinely distinct designs, checked in code?

All seven generate more than one design. The honest gradient:

- plotwise: three typologies plus a tolerance-based dominance filter; near-twins collapse.
- general-machines-assignment: three generators, each with its own envelope regime and its own
  check run; an independent checker verifies each.
- bangkok-plot-envelope: up to four variants with quantified distinctness thresholds (half plate
  AND at least three storeys more; open-ground shares), and failing designs never shown.
- bkk-feasibility: three generators (podium-tower, slab, courtyard) that name their binding
  constraint.
- bangkok-plot-feasibility: two families (rectangle, courtyard-void) with an honest one/two/none
  count and diagnostics when only one is distinct.
- bangkok-zoning-feasibility-3D: A/B where B is a 60 %-footprint variant of the same generator.
  Distinct driver, same family.
- bangkok-massing: two hand-shaped silhouettes with fixed plate ratios.

None of the seven scales one design to make a second. The weakest is bangkok-zoning-3D's A/B
pair, and it says so honestly.

### 9.5 What each refuses to answer, and how it says so.

- plotwise: undecided legal questions stop the engine until a human records a reading; gas list
  for EIA, fire, coverage; manual "to check" items say why and who signs them off; results held
  outside the zone; guards refuse absurd plots.
- general-machines-assignment: PASS requires primary source plus verified inputs (property-tested);
  interval thresholds show UNRESOLVED with the reason; verdict never stronger than the weakest
  check; FAR bonus only as labelled what-if; shadow studies deliberately not offered.
- bangkok-plot-envelope: passing designs carry only allow-listed warnings; outside ย.7 shows the
  zone name and no verdict; a passing design never sits beside its own evidence of a problem
  (tested).
- bangkok-zoning-feasibility-3D: UNVERIFIED, never a silent PASS; EIA is INFO only; part-within-
  500 m station proximity explicitly does not qualify.
- bkk-feasibility: not-assessed never pass; typed errors for malformed input; a hotel over 80
  rooms without the qualifying road or station gets cap 0 with the reason.
- bangkok-plot-feasibility: the engine "intentionally cannot return a legal feasibility pass";
  unsupported assumptions are stated; one-distinct-design cases say so.
- bangkok-massing: approximations are declared and editable; the height is shown as an outcome
  of GFA where the plan sets no cap.

Our posture (three axes, stated-and-applied rows, explicit unknowns) is at least as honest as the
best of these. What we lack is the published ledger of what the honesty cost us, and the
machine-checked link from each value to a page and line.

### 9.6 Bangkok rules a peer encodes that we do not.

From our engine code, missing from our current model and present in at least two peers:

- Parking: MR 7 / BMA 2544 cl. 83-85 with podium/basement modes, gross sqm per stall, and the
  20 m²- per-stall sanity clamp; parking counts in FAR (five peers).
- MR 33 access gates: 12 m frontage on a 10 m road (18 m over 30 000 m²), road continuity to a
  qualifying connector, the 12 m clear strip, the 6 m fire road ring, and the MR 33 FAR 10 cap.
- Use-size road conditions (plan cl. 16(10)(13), 36, 37): condo over 10 000 m², office over
  1 000 m² and the 10 000 m² ban, hotel over 80 rooms, with station-distance relief.
- Two height measures: H_class (roof deck) for classification, H_top (plus parapet and plant
  1.5 m) for the 2:1 plane and the 9/15 m distances; inclusive thresholds at exactly 23.00 m.
- Open-space detail: at least half permeable and planted, open-air parking counts as open space
  but not permeable, the fire road competes with the permeable share (competition shown).
- Building-height versus per-storey reading of setback clauses (MR 55 cl. 50 vs BMA 2544 cl. 54)
  with the stricter-of-both applied per floor; clear space 1-2 m on road edges; the BMA
  road-facing facade measure; the 2 m office rear walkway; waterway setbacks; front open space
  (BMA 2544 cl. 52(6)); EIA thresholds as information.
- The road-centreline setback under 10 m roads (6 m from centreline), the W/10 band for 10-20 m,
  and 2 m above.

The highest-value additions for our Silom scope: the MR 33 access gate with separate route
confirmation, parking with podium/basement modes, the two height measures with the parapet
increment, and the use-size road conditions. Our regulations.md already transcribes most sources;
what is missing is their implementation and their appearance as individually citable checks.

## 10. Recommendations

### ADOPT

1. **Pointer-checked rule evidence (plotwise).** Extend our rule profiles with page/line/token
   pointers and a CI check that the token exists at that spot in the source text we already hold.
   A wrong pointer must stop the build. Cost is low; the evidence chain becomes machine-checked.
2. **Capsule setbacks with a stated and tested margin (bangkok-plot-envelope, bkk-feasibility,
   general-machines).** Replace implicit buffer assumptions with per-edge capsules, circumscribed
   arcs with bounded overshoot, an explicit safety margin, and a harness that measures the worst
   distance shortfall over random plots. Port this into our engine behind the domain interface.
   This is the only category-3 geometry upgrade that is proven by the peers and portable to us.
3. **Independent re-checking of generated schemes (general-machines, bangkok-plot-envelope,
   bkk-feasibility).** The design itself carries storey polygons; a checker re-derives the ledger
   from those polygons alone. This is two days of work against our existing findings model and
   closes the generator-assumes-its-own-truth gap.
4. **Published finding ledger (bangkok-zoning-3D, bkk-feasibility, general-machines).**
   Keep `docs/research/findings-ledger.md`: every bug our audit or tests found, severity,
   reproduction, fix. Our existing work already contains this material; publishing it is the
   highest reviewer-value change per hour.
5. **Area-share zone resolution with named refusal (bangkok-zoning-3D, bkk-feasibility,
   plotwise).** When Silom zone polygons are obtainable with provenance, resolve by area share,
   name all covered zones, refuse blended FAR, and add a boundary-margin guard. Until then our
   explicit unknown stays.
6. **Road-width interval with worst-case-per-rule evaluation and an UNRESOLVED band
   (general-machines).** This upgrades our three axes with a concrete uncertain-input category
   and removes the need to choose one conservative number where rules pull opposite ways.
7. **Verified-input gate for PASS (general-machines, bkk-feasibility, bangkok-plot-feasibility).**
   Make it an asserted, fuzzed property that no check reaches PASS from unverified evidence,
   matching the intent of our axes with a machine-checked formulation.

### CONSIDER

- **MR 33 access gate, parking, and use-size conditions** (multi-peer): pick the two our Silom
  demo plot actually exercises and implement them as individually citable checks. Do not bolt on
  all of them at once.
- **Continuity of the MR 33 route check** as a separate user confirmation (`route-verified`,
  general-machines D28 / bkk-feasibility D1-D12): our road input conflates frontage width with
  route quality today.
- **MCP endpoint over our engine** (bkk-feasibility): our engine is already a pure function; a
  read-only streamable MCP surface with a share-link round-trip test is a differentiator the
  evaluator can run.
- **Money model** (plotwise): sourced unit values and a rough first cost; keep it clearly labelled
  as an estimate and never coupled to legal findings.
- **Design dominance ranking with tolerance** (plotwise rank.ts) to complement our geometric
  plane residual: ours measures geometric distinctness, theirs measures metric distinctness;
  the two together are stronger than either.
- **Exact continuous envelope facets** (bangkok-plot-envelope) instead of per-level plates where
  the renderer can take them; keep per-level numbers for the ledger.
- **Measured context-height honesty** (bangkok-plot-envelope meta.json): publish a calibration of
  our fixture heights against whatever ground truth we can obtain, with limits stated.
- Room for one process idea: the **independent oracle with a disagreement triage**
  (bkk-feasibility) is the strongest process the peers have, but it costs a second full reading of
  the law. Consider it only at release-review time, scoped to the rules our findings depend on.

### REJECTED

- Uniform setback approximations and "front = 35 % of road width" (bangkok-massing): too coarse
  against the legal text; its honesty does not fix its error.
- Centroid or `result[0]` zone and envelope decisions (rejected artifacts): every substantial
  peer computes area shares and majority zones; a centroid reading silently answers a straddling
  plot wrongly.
- Blended FAR across zones (all peers refuse it; general-machines documents why).
- FAR purchase and bonus inside a compliant total (plotwise shows it as a ceiling;
  general-machines as labelled what-if). Keep bonuses out of compliant sums.
- EIA numbers driving design choice (bangkok-zoning-3D removed this; INFO only).
- polyclip-ts bignumber booleans everywhere (general-machines): exact but slow; only with the
  convex fast paths it ships.
- Any "verified zone" claim sourced from a third-party polygon (bangkok-zoning-3D audit R2
  removed exactly this claim; we already refuse it).
- Terra-draw and deck.gl as stack additions: our drawing and Three.js layer work; nothing proven
  justifies a rewrite.

## 11. Proven category-3 findings (for the final message)

1. bkk-feasibility proves a setback-distance guarantee we lack (stated margins, a fuzzed 300-plot
   deficit harness, a checker that fails a 0.5 mm shortfall), and measured the compounding
   rounding bug (6.6 mm) it fixed. Proof: `ENGINE-NOTES.md` numeric guarantees table,
   `test/deficit.local.ts`, `test/golden.test.ts`.
2. bangkok-plot-envelope proves arc-overshoot-bounded capsules and mesh invariants by
   construction and test. Proof: `src/core/geom/capsule.ts` arc algorithm and the adversarial
   `breaklist` suite.
3. general-machines-assignment proves, by property tests on fuzzed concave plots, that envelopes
   stay contained, storeys are monotone, areas reconcile, and unverified inputs never yield PASS.
   Proof: `src/engine/property.test.ts`.
4. bangkok-plot-envelope publishes a measured accuracy report for its context building heights
   (calibration against 191 ground-truth buildings, per-band errors, explicit limits).
   Proof: `public/data/meta.json` `heightEvaluation`. We publish no equivalent measurement.

SUSPECTED, with the settling experiment: clipper2-ts may beat martinez at our scale (speed,
degeneracy). Three peers chose it and one peer's audit documents the same martinez crash we hit.
Experiment: port one envelope cut behind our domain interface, run both libraries over our
golden set plus a 300-random-plot deficit harness, and compare crash rate, worst shortfall, and
time. Until then, no verdict.

Substantial repos: plotwise, general-machines-assignment, bangkok-plot-envelope,
bkk-feasibility. Mid: bangkok-plot-feasibility (process-heavy, engine-light),
bangkok-zoning-feasibility-3D (small but engine-solid). Sketch: bangkok-massing.
All seven cloned and read; nothing was inaccessible.
