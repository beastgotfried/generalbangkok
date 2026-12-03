# Place-a-plot research log

## Why this exists

A contractor opening SiteLens cold inherits an example boundary or must draw
every vertex from nothing. The fastest path to a useful study is: point at a
map spot, get a sensible starting plot there, drag its vertices to match
reality. The engine's refusal rules decide what "sensible" must mean, because
a starting plot that the engine rejects is worse than no plot.

## The engine rules a placed plot must satisfy

Found by reading `packages/engine/src/road.ts` and `evaluate.ts`:

- `makeRoadFrame` refuses when the straight facing centreline crosses the
  plot (vertices on both sides of the infinite line through `road.a`/`road.b`)
  or when every vertex sits on the centreline. `road-frontage` then fails the
  whole study.
- `plot-validity` fails for fewer than 3 vertices, self-intersection,
  collinear degeneracy, repeated points, or non-positive area.
- The UI layer refuses coordinates outside `context.bbox`: storage
  `coordinate()`, the vertex editor clamp, and `PlanView.inContext` all
  enforce it, and the checks panel reads bbox-less pink geometry as an error.
- `road-reserve-overlap` stays a valid 'unknown'/'pass' check; clearance
  beyond the half-reserve keeps it a pass.

## Decisions

- Shape: a square of `medianPresetAreaM2` (the middle of the three shipped
  example areas; computed 2328 m2 for the current Silom snapshot), so a
  placed study starts life between the examples the reader trusts.
- Orientation: front edge parallel to the nearest `isFrontageCandidate`
  road segment (straight centreline), which is what a real parcel does; the
  plot sits on the side of the road the click was on.
- Placement rule: centred on the click when the facing centreline would
  clear the plot; otherwise slide back so the front edge sits half a reserve
  plus clearance behind the centreline. A click inside the carriageway band
  refuses, and so does any placement whose ring leaves `context.bbox` or
  whose nearest candidate road is farther than 150 m. Nothing is placed on
  refusal; the toolbar says why.
- The placed plot keeps the study's existing reserve width, using the same
  policy as the manual facing-road select.

## Progress

- place-plot.ts written; 10 unit tests green (median, orientation, area,
  slide, carriageway refusal, coverage refusal, no-road refusal, nearest
  choice, engine evaluation of a shipped-context placement).
- PlanView wired: separate `placing` channel (class `is-placing`, Escape,
  self-clearing toolbar message, handle-tap guard); no change to the wheel
  pan, vertex drag, or error panel paths.
- App.tsx wired with mutual exclusion between drawing and placing.
- styles.css extended at the end only (crosshair, placing toolbar, sticky at
  <= 679px mirroring the drawing rule).
- e2e appended: gesture non-collision while placing; carriageway refusal;
  successful swept placement; drag-after-place still reshapes.

## Verification

- `npm run check` passes: typecheck, 153 unit tests (143 before, +10 new),
  build.
- `npx playwright test tests/e2e` passes: 32 tests (30 before, +2 new).
- Flow screenshots live in `.artifacts/`:
  30-place-plot-refusal.png (carriageway refusal in the toolbar),
  31-place-plot-placed.png (fresh 4-vertex plot, model updated),
  32-place-plot-dragged.png (same plot after a vertex drag).

## Notes from verification runs

- One pre-existing flaky e2e surfaced during repeated full-suite runs:
  `visual.spec.ts` press-and-hold street test ("a tap must do nothing").
  It failed once in nine runs of the untouched base commit and twice in
  twelve runs of this branch; the branch has since passed five consecutive
  full runs. It runs in street view, in a file this task may not edit, and
  the failure is a timing race, not a behaviour change: nothing in the
  place mode touches the walker or the tap channels.
- The place-plot e2e tests themselves passed in every one of those runs.
