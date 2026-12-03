# Usable-area breakdown (explains where the plot area goes)

## Goal

Answer "which parts of the land can I not use, and why". Decompose the drawn
plot into labelled regions whose ledger sums exactly to the plot area:

- net buildable
- taken by the road reserve
- taken by the road-front setback band
- taken by the side/rear setback
- an explicit remainder, never hidden

## Design decisions

- The breakdown reuses `offsetPolygonInward`, `clipPolygonsByHalfPlane` and
  `differencePolygons` from `packages/engine/src/geometry.ts`. No new geometry.
- The buildable region is computed with the same operation and order as
  `buildBaseRegion` in `evaluate.ts`, so the bar's "net buildable" equals the
  existing "Buildable area after side and road setbacks" finding exactly.
- Measured on the shipped Silom study (scratch test, removed afterwards):
  - plot area (unsnapped) 2700.188082
  - snapped canonical area 2700.178249, delta 0.009833
  - buildable 2106.098265 — identical to the engine's published number
  - named regions tile the snapped plot to -9.1e-13 (float noise)
  - default study has no road-reserve or band overlap: reserve=0, band=0
- The geometry helpers snap every boolean input to whole millimetres (see the
  documented reason in geometry.ts: polygon-clipping throws on near-coincident
  vertices). The snapped regions therefore tile the snapped plot, and the
  snapped plot differs from the raw plot area by up to ~perimeter x 1 mm.
  That delta cannot be located in any named region, so the remainder row
  carries it as an arithmetic closure: area = plotArea - sum(named regions).
  The sum of all regions then equals the published plot area to float noise
  for every input, and the remainder's cause text says where the value comes
  from.
- The shipped default has empty road regions (road reserve 0, band 0). The
  panel drops empty regions so no zero-width bar segment can render as a
  sliver; the remainder stays visible whenever it is not exactly zero.
- Region order: buildable, road reserve, road-front setback, side setback,
  remainder.

## Files owned

- packages/engine/src/usable-area.ts (+ usable-area.test.ts)
- packages/engine/src/index.ts (one function export line)
- apps/web/src/UsableArea.tsx (+ UsableArea.test.ts)
- apps/web/src/styles.css (append only)
- apps/web/src/App.tsx (one import line, one JSX line)
- tests/e2e/visual.spec.ts (append one test)

## Measured results

Shipped Silom study (plot area 2700.188082, displays as 2,700.2 at one decimal):

| Region | m² | % of plot |
| --- | --- | --- |
| Net buildable | 2106.098265 | 77.9982 |
| Road reserve | 0 | 0 |
| Road-front setback | 0 | 0 |
| Side and rear setback | 594.079984 | 22.0014 |
| Unassigned remainder | 0.009833 | 0.0004 |

Sum = 2700.188082 = plot area, delta 0. The road rows are empty because the
shipped study sits clear of the corridor; the panel drops empty rows and the
bar never draws them.

Concave L-shape on the centreline (reserve and band present, road 12 m,
setback 1 m, plot area 2099.999999967986):

| Region | m² | % of plot |
| --- | --- | --- |
| Net buildable | 1524.4 | 72.590476 |
| Road reserve | 360.0 | 17.142857 |
| Road-front setback | 72.0 | 3.428571 |
| Side and rear setback | 143.6 | 6.838095 |
| Unassigned remainder | -0.000000032 | -0 |

Reserve 60 x 6 and band 60 x 1.2 are hand-checkable strips. Sum delta 0.

## Progress

- [x] Read geometry.ts, evaluate.ts, road.ts, domain types, App.tsx, styles.
- [x] Measured snap behaviour on the default Silom study.
- [x] Engine module + tests (8 tests).
- [x] Web component + tests + styles + App wiring (4 tests).
- [x] E2E test (1 test) + screenshots to .artifacts/.
- [x] npm run check: 155 unit tests. Full e2e: 31 tests.
