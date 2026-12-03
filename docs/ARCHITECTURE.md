# SiteLens architecture

SiteLens is a modular TypeScript application deployed as static browser assets. A Web Worker runs the shared evaluator. A separate Node CLI acquires and normalizes context before it is shipped. The domain contract is the boundary between those responsibilities.

The product context is **Silom, Bang Rak**. The Ari extract remains archived under `data/sites/ari` for provenance and future research, but it is not selectable or bundled into the product. A context snapshot selects mapped surroundings; it does not assign legal zoning. The Y.9 profile is explicitly a reference, with parcel-zone verification still outstanding.

The 3D renderer is Three.js 0.187 through React Three Fiber 9.8 with drei camera controls. It uses the default WebGL renderer in a local EPSG:32647 metre frame. The browser has no runtime data API or tile dependency: bundled OSM-derived context and the engine assessment are the inputs. See [the 3D stack decision](3D-STACK.md) for the comparison with Babylon.js, CesiumJS, MapLibre GL JS, deck.gl, and WebGPU.

## Runtime map

```mermaid
flowchart TD
  Context["@sitelens/data\nContext snapshots + source records"] --> App
  Rules["Versioned reference profile\nFAR / OSR / open space / height assumptions"] --> App
  App["apps/web · React\nRegion + plot + road + program"] --> Scenario["@sitelens/domain · Scenario"]
  Scenario --> Hook["useAnalysis\nDebounce + increasing request ID"]
  Hook --> Worker["analysis.worker.ts\nWeb Worker"]
  Worker --> Engine["@sitelens/engine\nevaluateScenario"]
  Engine --> Assessment["Assessment\nEnvelope · designs · floor ledger · findings"]
  Assessment --> Latest["Latest-response reducer\nReject superseded responses"]
  Latest --> Plan["PlanView · SVG\nMap and boundary editor"]
  Latest --> Scene["SceneView · Three.js + React Three Fiber\nActual context + candidate floor plates"]
  Latest --> Audit["Checklist and source inspection"]
  Latest --> Export["JSON assessment export"]
  App <--> Storage["Validated local storage\nSeparate saved inputs per context"]
  Plan -->|"Boundary edits"| App
```

The UI imports projection helpers for rendering coordinates. Legal comparisons, polygon area, floor budgets, and candidate findings are calculated by the engine. A new scenario immediately hides the old assessment, including during the render before its worker request is sent. Exports are enabled only for the current, valid result.

## Package boundaries

| Package | Owns | Depends on | Does not own |
| --- | --- | --- | --- |
| `@sitelens/domain` | Typed inputs/outputs, evidence states, source references, units | TypeScript only | Network, geometry algorithms, UI |
| `@sitelens/engine` | Projection, geometry, budgets, candidate search, findings, fingerprint | Domain, proj4, Clipper, polygon-clipping | DOM, React, network, storage, clock |
| `@sitelens/data` | Silom context snapshot, archived source metadata, reference rules | Domain contract | Runtime downloads, automatic legal zoning resolution |
| `@sitelens/web` | Study editing, rendering, worker orchestration, local save, export | Domain, engine API, data, React/Three.js | Independent regulatory arithmetic |
| `scripts/data` | Explicit acquisition, normalization, cache, source/notice output | Node APIs, projection library | End-user request processing |

The public domain contract includes `SiteContext`, `Scenario`, `RuleProfile`, `Assessment`, `Scheme`, `FloorPlate`, and `Finding`. All are serializable across the worker boundary. Every finding has status, measured value, limit, unit, relation, explanation, and source IDs.

## Geometry and assessment pipeline

```mermaid
flowchart LR
  Input["Scenario"] --> Validate["Validate inputs\nand simple polygon"]
  Validate --> Project["EPSG:4326\n→ EPSG:32647\n→ local metres"]
  Project --> Setbacks["Side offset +\nroad reserve setback"]
  Setbacks --> Envelope["Clip each level at\nits TOP elevation"]
  Envelope --> Search["Broad/slender\ncandidate search"]
  Search --> Ledger["Sum exact rendered\nfloor-plate areas"]
  Ledger --> Findings["FAR · OSR · land open space\nheight · coverage · evidence"]
  Findings --> Result["Assessment"]
```

Internal rings are open; holes are explicit. Offsets use millimetre quantization. Areas and remaining arithmetic use double precision with documented numerical tolerances. The input fingerprint is FNV-1a 64-bit for deterministic identity, not a cryptographic signature.

Core identities:

- GFA = sum of the areas of all returned floor plates.
- Ground coverage = area of the union of rendered floor plates.
- Open space = plot area minus ground coverage.
- FAR = GFA / plot area.
- OSR = 100 × open space / GFA.
- Land open-space share = open space / plot area, a separate condition.

The height-and-setback envelope is geometric. FAR and OSR are coupled area budgets, so the raw envelope is not a permission to fill every level. Candidate generation obeys the budgets; the UI labels the geometric layer as a height envelope. `maxGfaM2` is an upper bound under the search assumptions, not an entitlement or a rendered design.

The initial road model accepts one explicit straight facing frontage and excludes OSM service roads from the selector. OSM width is a screening estimate, never a verified legal reserve. It measures the height plane to the opposite road reserve boundary. Corner sites, curved roads, full frontage/access routing, area-triggered extra-large-building conditions, use exceptions, overlays, permeability, and FAR bonuses remain outside full legal coverage.

## Evidence boundary

```mermaid
flowchart LR
  Numeric["Modeled numeric checks"] --> Gate["Overall evidence and coverage gate"]
  Parcel["Plot / zone / road evidence"] --> Gate
  Coverage["Profile status + omitted conditions"] --> Gate
  Gate --> Verdict["Indeterminate / noncompliant / infeasible"]
```

A district is not a zoning polygon. OSM footprints are not title-deed boundaries, and source road widths are not necessarily legal reserves. Most neighboring heights are estimates. Synthetic study presets are labeled as such. Missing or assumed evidence is retained in the scenario and findings.

During initialization, incomplete legal coverage keeps both the overall assessment and individual designs indeterminate even if all implemented numeric checks pass. An invalid plot produces a visible input error and disables export. An otherwise valid plot that cannot fit a design produces an infeasible assessment.

## Data refresh and reproducibility

```mermaid
flowchart LR
  OSM["OpenStreetMap / Overpass"] -->|"Explicit refresh only"| Raw["Ignored raw cache"]
  Raw --> Normalize["Node ingestion CLI\nValidate · project · normalize · estimate"]
  Normalize --> Snapshot["Versioned context JSON"]
  Normalize --> Source["Source record\nEndpoint · query · timestamps · hashes"]
  Normalize --> Notice["ODbL notice and transformations"]
  Snapshot --> Tests["Fixture and scenario tests"]
  Tests --> Bundle["Static application build"]
```

The refresh path is separate from application startup. The browser uses bundled context assets and self-hosted fonts. OSM outage or API throttling does not interrupt an existing study. Raw caches and assignment material are not published. OSM-derived data retains ODbL attribution and obligations separately from project code.

## Persistence and concurrency

The UI keeps one active `Scenario`. Each edit submits a monotonically increasing request ID after a short debounce. Only the matching response can become current. Context switches remount the workspace, terminate its old worker, reset the camera and assessment, and restore only inputs validated against the new context bounds.

Local storage is scoped by context ID and schema version. Restoration accepts only bounded editor values; it cannot replace the current rule package or elevate evidence to verified. A JSON export binds the current scenario, reference profile, source records, engine version, input fingerprint, and result. The static build is base-path aware and carries the ODbL notice with the published artifact.

## Quality and delivery

- Vitest covers invalid/concave/split/collapsed polygons, projection, ledger arithmetic, OSR, road-height conditions, determinism, evidence gating, saved-input validation, response ordering, and actual context scenarios.
- Playwright covers real interactions, local restoration, current-result exports, invalid-boundary recovery, region changes, and narrow layouts.
- CI installs from the lockfile, type-checks, runs tests, and builds static output.
- The 3D scene loads separately. Rendering is demand-driven; context meshes are batched; the plan and findings remain the fallback and accessible representation. The Silom context asset is bundled, so tile-based streaming and further chunk splitting remain scaling work.

## Growth path

The next production gate is one verified zoning sub-area and a reviewed rule release, supported by authoritative parcel/frontage evidence. Coverage should expand through data/rule packages and explicit predicates rather than UI branches.

Shared projects can later introduce an API, immutable snapshot storage, authorization, tenant isolation, and PostGIS. That service would call the same evaluator with the same serialized contract. Large context coverage can move to tiles and larger candidate searches to background jobs. Those capabilities are roadmap items, not components of the current deployment.

See [the file map](STRUCTURE.md), [the 3D stack decision](3D-STACK.md), [engine details](ENGINE.md), [actual context sources](DATA.md), [regulation research](research/regulations.md), and [release gates](ROADMAP.md).
