# SiteLens analysis engine

## 1. Scope

`packages/engine` is a pure TypeScript screening engine. It has no clock, network, DOM, React, or storage access. It owns every area calculation, every geometry operation, and every screening finding. The UI only displays its output.

The engine does not approve a project. A numeric pass is not a permit, a legal opinion, or a planning approval. The selected rule profile remains a screening input until a primary source and the parcel zone are verified.

## 2. Public exports

```ts
project(lonLat: LonLat, origin: LonLat): Point2
unproject(point: Point2, origin: LonLat): LonLat
polygonArea(polygon: Polygon2): number
evaluateScenario(scenario: Scenario): Assessment
```

`packages/engine/src/index.ts` also exports `ENGINE_VERSION`, `ASSESSMENT_SCHEMA_VERSION`, `PROJECTED_CRS`, and `isValidLonLat`.

## 3. Coordinates and projection

- Storage coordinates are EPSG:4326 longitude, latitude. The order is longitude first.
- The engine projects each point to EPSG:32647 (WGS84 / UTM zone 47N).
- The engine subtracts the projected site origin. The result is a local metre coordinate.
- All area, offset, clipping, and candidate geometry uses local metres.
- The engine never calculates area in degrees or Web Mercator.
- `unproject` adds the projected origin and returns EPSG:4326 longitude, latitude.

## 4. Plot validation

The engine validates the projected plot ring before any analysis. A valid plot has all of these properties:

- At least 3 vertices.
- Only finite coordinates.
- No repeated consecutive vertices.
- No repeated first vertex at the end. Domain rings are open.
- No non-adjacent repeated vertex.
- No collinear consecutive triple. The perpendicular distance tolerance is 1e-6 m.
- No self-intersection between non-adjacent edges.
- Positive outer area.
- Holes are simple, strictly inside the outer ring, and disjoint from each other.
- Positive net area after holes are subtracted.

The engine does not repair an invalid plot. It returns an `infeasible` assessment with a failed `plot-validity` finding, an empty buildable region, no envelope, no schemes, and a warning. The returned plot is the raw projected ring, not a repaired ring. The measured plot area is 0 for an invalid plot.

Representation normalization is separate from validation. A valid polygon gets a deterministic representation:

- Outer ring counter-clockwise.
- Hole rings clockwise.
- Each ring starts at its lowest vertex.
- Holes are ordered geometrically.

This normalization changes no geometry. Winding and ring start are representation choices only.

## 5. Input fingerprint

`Assessment.inputFingerprint` is a deterministic identifier. It uses a canonical JSON form of these values:

- Engine version and assessment schema version.
- Scenario and site identifiers.
- Origin, plot, road, program, rule profile, evidence flags, and source records.
- The normalized local plot, rounded to 1e-6 m.
- Longitude and latitude values, rounded to 1e-9 degrees.

The hash is FNV-1a 64-bit, written as `fnv1a64:` and 16 hexadecimal digits. It is a cache and comparison key. It is not a cryptographic signature.

## 6. Geometry operations

### 6.1 Inward offsets

Side and high-rise setbacks use `clipper-lib` integer-millimetre coordinates:

- Metres are multiplied by 1000 and rounded.
- A negative delta moves outer rings inward.
- Holes have opposite orientation, so they expand outward.
- The operation is hole-aware and supports multiple outer rings.
- A narrow neck can split the result into multiple parts.
- A collapsed part disappears. An empty result is a supported state.

The engine does not use a bounding box as a replacement for a concave plot. The engine does not scale a concave plot around its centroid. Candidate insets use the same inward offset operation.

Boolean operations use `polygon-clipping` in local metres:

- Union of rendered floor plates for ground coverage.
- Intersection with road and height half-planes.
- Difference operations when needed.

### 6.2 Road frontage

The scenario road is one explicit straight facing frontage. The road line is the centreline. `widthM` is the full road reserve between land boundaries.

The engine rejects a road that crosses the plot:

- If plot vertices lie strictly on both sides of the centreline, the road is ambiguous.
- If every plot vertex lies on the centreline, the facing side is ambiguous.
- An ambiguous road returns an `infeasible` assessment with a failed `road-frontage` finding.

The engine also warns when part of the plot lies inside the road reserve. It does not silently repair that overlap.

### 6.3 Road front rule

The road-width front rule is a reference screening assumption:

| Full road width | Minimum distance from road centreline |
| --- | --- |
| `< 10 m` | `6 m` |
| `10 m` to `20 m` | `width / 2 + width / 10` |
| `> 20 m` | `width / 2 + 2 m` |

These values reproduce the BMA clause 50 bands used by the reference profile. The engine does not model the BMA low-rise exemption.

### 6.4 Height plane

The 2:1 plane is measured from the **opposite road-reserve boundary**, not from the centreline. For a floor with TOP elevation `z`, the engine keeps points whose perpendicular distance `d` to the opposite boundary satisfies:

```text
z <= roadHeightSlope * d
```

Therefore the half-plane boundary is at:

```text
distance from opposite boundary = z / roadHeightSlope
```

With a road reserve width `W` and an interior normal that points from the centreline to the plot, the opposite boundary is:

```text
oppositeBoundary = roadCentrelinePoint - interiorNormal * W / 2
```

The allowed side is the plot-interior side. The plane cuts each floor plate at its own top elevation. A higher floor loses more frontage area when the plane binds.

`roadHeightSlope` is height divided by horizontal distance. The reference value `2` means height must not exceed twice the distance to the opposite road boundary. It is not horizontal metres per metre of height.

### 6.5 High-rise conditions

The high-rise path is used only when all of these conditions hold:

- The target can reach the configured high-rise threshold.
- The road width meets `highRise.minimumRoadWidthM`.
- The absolute height cap still permits a floor at or above the threshold.

The high-rise base applies:

1. An all-round offset of `max(sideSetbackM, highRise.setbackM)` from plot boundaries.
2. A road-side minimum distance of `max(roadBandSetback, roadWidth / 2 + highRise.setbackM)` from the road centreline.

Step 2 applies the 6 m high-rise setback from the public road boundary. The plot edge alone is not sufficient when the plot is inside or near the reserve.

If a scheme reaches the high-rise threshold, it renders findings for:

- Road width against the configured minimum.
- All-round setback from land boundaries.
- Public-road boundary setback.

If the road width is too small, no high-rise candidate is generated. Low-rise candidates are capped below the threshold. The engine never creates a high-rise scheme that fails its high-rise gate.

## 7. Open space, FAR, coverage, and GFA

### 7.1 Exact definitions

- `GFA` is the exact sum of the rendered per-floor plate areas.
- `footprintAreaM2` is the area of the union of all rendered floor plates. This handles overhang without double counting.
- `openSpaceM2 = plotAreaM2 - footprintAreaM2`, clamped at 0.
- `FAR = GFA / plotArea`.
- `OSR = 100 * openSpace / GFA`. The denominator is GFA, not plot area.
- `landOpenSpaceRatio = openSpace / plotArea`.
- `coverage = footprintArea / plotArea`.

### 7.2 Two separate open-space tests

The engine checks and reports both tests:

1. **Zoning OSR**: `100 * openSpace / GFA` must be at least `rules.osrMinPercent`. The reference profile value is 4.5%.
2. **Land-area open space**: `openSpace / plotArea` must be at least `rules.minimumOpenSpaceRatio[use]`. The reference values are 0.30 for residential use and 0.10 for office use.

`minimumOpenSpaceRatio` is a land-area ratio. It is not a second OSR percentage and it does not use GFA as its denominator. Both tests can bind at the same time. At FAR 7, a 4.5% OSR equals 31.5% of land area; this is arithmetic, not a legal text.

### 7.3 Candidate budgets

A candidate is feasible only when all of these checks pass:

- `FAR <= farMax`
- `OSR >= osrMinPercent`
- `landOpenSpaceRatio >= minimumOpenSpaceRatio[use]`
- `coverage <= program.coverageRatio`
- `height <= absoluteHeightM` when the profile sets a cap
- `floors <= targetFloors`
- High-rise gate when the height reaches the threshold

The engine searches floor counts from the maximum legal floor count downward. It does not select a floor count that breaks a budget.

### 7.4 `maxGfaM2`

`maxGfaM2` is a coupled budget upper bound. It is separate from the rendered envelope. For each legal path, the engine computes:

```text
A1 = largest rendered envelope floor-plate area
r  = osrMinPercent / 100
m  = minimumOpenSpaceRatio[use]

for n = 1 .. envelope floor count:
  osrFootprintCap    = plotArea / (1 + r * n)
  landFootprintCap   = (1 - m) * plotArea
  footprintCap       = min(A1, coverageRatio * plotArea,
                           landFootprintCap, osrFootprintCap)
  gfa                = min(n * footprintCap, farMax * plotArea)
  maxGfa             = max(maxGfa, gfa)
```

The engine evaluates the low-rise legal base and, when available, the high-rise legal base. It reports the larger budget.

`maxGfaM2` is an upper bound. It assumes a uniform footprint per floor and the envelope's maximum floor area. The slope plane, split floor plates, podium losses, and legal coverage gaps can make a real design smaller. The value is not a rendered design, a permit, or an entitlement.

## 8. Candidate generation

The engine builds two legal base regions:

- **Low-rise base**: side setback plus road frontage setback.
- **High-rise base**: high-rise all-round setback, road frontage setback, and public-road boundary setback.

Every floor plate is the base footprint clipped by the height half-plane at that floor's TOP elevation.

### 8.1 Scheme A: footprint-first

Scheme A uses the low-rise base. The engine searches the largest feasible floor count on that footprint. If the full footprint breaks coverage, FAR, land open space, or OSR even with one floor, the engine finds the smallest deterministic inward inset that makes one floor feasible, then repeats the floor search.

The result is a wide, lower massing. It is not a bounding box.

### 8.2 Scheme B: tower-first

Scheme B uses the high-rise base when the high-rise path is legal; otherwise it uses the low-rise base. The engine searches the largest legal floor count from `targetFloors` downward. For each floor count, it finds the smallest deterministic inward inset that satisfies every budget, then adds a further deterministic inset when possible. The extra inset makes the plan distinct from Scheme A.

The result is a smaller-floor-plate, generally taller massing. The engine never uses centroid scaling.

### 8.3 Distinctness and infeasibility

The engine compares the ground footprint keys of the two schemes. It also compares the full massing key. If the shapes match, the second scheme is discarded. The engine does not fabricate a duplicate.

- No positive candidate: `verdict = "infeasible"`, empty schemes, and a failed candidate finding.
- One distinct candidate: `verdict = "indeterminate"` with a warning. The engine does not duplicate it.
- Two distinct candidates: both are reported.

## 9. Findings, sources, and verdict

Every finding has:

- A stable ID and readable label.
- `status`: `pass`, `fail`, or `unknown`.
- `measured`, `limit`, `unit`, and `relation`.
- A readable explanation.
- At least one `sourceIds` entry.

### 9.1 Source IDs

The engine cites the actual source IDs from the selected rule profile:

- FAR and OSR: `bkk-plan-2013`.
- Land-area open space: `mr33` and `bma-building-2544`.
- Road bands and height plane: `bma-building-2544` and `mr55`.
- High-rise threshold, road width, access, and setback: `mr33` and `bma-building-2544`.
- Land use and overlays: `bkk-plan-2013` and `bma-building-2544`.

If a preferred ID is absent, the engine cites the profile source IDs that exist. If the profile declares no source, it uses the internal `engine:rule-profile` reference.

Geometry, projection, program, and budget findings also cite internal derivation IDs such as `engine:geometry`, `engine:epsg-32647`, `scenario:program`, and `engine:far-osr-budget`. These IDs identify engine checks. They are not external legal sources.

### 9.2 Evidence status

The engine reports evidence findings for:

- Plot boundary evidence.
- Zone evidence.
- Road-width evidence.
- Rule profile status.
- Rule source coverage.

`verified` gives a pass. `assumed` or `unknown` gives an unknown finding. The overall verdict becomes indeterminate.

### 9.3 Legal coverage gaps

The initialization engine does not model these legal conditions. It reports them as explicit unknown findings, not as silent passes:

- High-rise public-road frontage, continuous access route, 12 m access strip, and 6 m fire-access road.
- The extra-large building trigger at 10,000 m² GFA.
- The 18 m road condition above 30,000 m² GFA.
- Y.9 use limits, office and commercial area thresholds, hotel limits, BTS and road-width exceptions.
- L.2 road planting, L.5 flood retention, Y.9 sub-area rules, and conservation overlays.
- The requirement that at least 50% of open space is permeable for planting.

These findings remain unknown for the initialization release. Therefore the overall verdict stays `indeterminate` even when every supplied evidence flag is `verified`. The engine does not produce `screening-pass` while legal coverage is omitted.

### 9.4 Verdict rules

```text
no positive candidate                         -> infeasible
a rendered scheme fails a numeric check       -> noncompliant
fewer than 2 distinct candidates              -> indeterminate
target high-rise path fails                   -> indeterminate
any unknown finding                           -> indeterminate
otherwise                                     -> screening-pass
```

The last state requires complete legal coverage. The initialization release does not have it.

## 10. Reference profile alignment

The engine is compatible with `referenceRules` in `packages/data/src/rules.ts`:

- FAR 7:1.
- OSR 4.5% of GFA.
- Land open space 0.30 residential and 0.10 office.
- Side setback 3 m as a screening assumption.
- No absolute height cap.
- Height plane slope 2, measured from the opposite road boundary.
- High-rise threshold 23 m.
- High-rise road width 10 m.
- High-rise all-round setback 6 m, including the public road boundary.

The profile status is `reference`. The parcel zone is not verified. Ari and Thong Lo are study areas, not zone evidence.

## 11. Limitations

- One straight facing road only. Corner plots, two-road sites, curved roads, service roads, and roads at least 80 m wide are not modeled.
- The road reserve is symmetric about the input centreline. A real survey can differ.
- The 12 m frontage, access, connectivity, and fire-access checks are absent.
- Extra-large building rules are not modeled.
- Y.9 use thresholds and overlays are not modeled.
- Open-space permeability is not modeled.
- FAR bonuses are not modeled.
- Height is ground to the top of the rendered floor plates. Rooftop equipment and gable or hip roof measurement are not modeled.
- GFA is the sum of rendered floor plates. Building-control exclusions are not modeled.
- Podiums, landscape credits, green roofs, and off-site open space are not credited.
- The 3 m side setback is an assumption, not a transcribed rule.
- The height plane is a straight-road screening interpretation. It is not a cadastral or road-survey product.
- `maxGfaM2` is an upper bound with a uniform-footprint assumption.
- The engine uses an internal safety limit of 200 floors. A larger `targetFloors` is capped with a warning.
- The fingerprint is not cryptographic.
- Offset coordinates are quantized to integer millimetres. This is below ordinary design precision but it is not exact real-number geometry.

## 12. Tests and commands

Run the focused engine tests:

```bash
npx vitest run packages/engine/src
```

Run the TypeScript check:

```bash
npx tsc --noEmit
```

The engine test suite covers:

- Concave L-shaped plot retention.
- Self-intersection, repeated vertex, collinear, and collapsed plot rejection.
- Hole-aware inward offset.
- Split and collapsed offsets.
- Two distinct candidates without duplicates.
- Exact GFA floor ledger and FAR budget.
- OSR with GFA as denominator, separate land-area open space.
- Road-height slicing at the floor TOP elevation.
- Opposite road-boundary plane origin.
- High-rise public-road boundary setback.
- Deterministic output and input fingerprint.
- Projection round trip.
- Verified evidence with omitted legal coverage staying indeterminate.
- Larger setback never increasing available area or budget.
- Reference profile source IDs and extra-large and 18 m road gap findings.