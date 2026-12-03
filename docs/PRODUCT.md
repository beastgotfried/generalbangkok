# Product contract

This is the decision record the build follows. `docs/BRIEF.md` states the mandate,
`docs/ROADMAP.md` states the long horizon, and this document states what release one
is and is not. Where they disagree, this document wins for release one.

Scope is **Silom, Bang Rak** only.

## 1. User and job

A Bangkok developer or development manager holding a plot they could buy or build on,
deciding whether it is worth paying an architect for a concept design.

They are not asking "is this approved". They are asking **"roughly how much floor area
can this plot carry, and what would stop it"** — and they need the answer fast enough to
try several plot boundaries in one sitting.

The product is a **screening instrument**. Its value is a defensible number with every
assumption visible, not a permit.

## 2. Primary journey

1. Land in the Silom study area with a plot already drawn and already evaluated. No empty state.
2. Read the headline: gross floor area, FAR against the limit, height, open space.
3. Change something — draw a new boundary, switch use, pull the storey slider.
4. Watch the envelope, the candidate schemes, and the ledger move together.
5. Open a failed or unknown check and see which constraint and which source caused it.
6. Export the JSON and hand it to whoever asks where the number came from.

Step 1 is a product commitment: the first frame must already be a complete worked
example. Step 4 is the one the assignment judges — plate geometry, metrics ledger, and
export must agree on the same numbers at all times.

## 3. Required inputs

| Input | Control | Range | Default evidence |
| --- | --- | --- | --- |
| Study boundary | Plan-view drawing, vertex editor, or preset | Inside the context bbox | `assumed` once edited |
| Building use | Condominium / Office | two values | — |
| Target storeys | slider | 1–30 | — |
| Floor-to-floor | slider | 2.8–4.5 m | — |
| Target coverage | slider | 20–80 % | — |
| Facing road | segment picker over context roads | non-service roads only | `assumed` |
| Road reserve width | slider, independent of mapped width | 4–40 m | `assumed` |
| Boundary setback | slider over the reference profile | 1–10 m | profile is `reference` |

Nothing is a required field. Every input has a working default, because a screening tool
that opens on a form has already lost the user.

Use selection carries floor-to-floor with it (condominium 3.2 m, office 3.6 m). That is a
convenience default, not a rule, and the user may override it.

## 4. States and evidence labels

Three independent axes. Collapsing them is the single worst failure this product can make.

**Evidence** (`verified` | `assumed` | `unknown`) — per input. Describes where a value came from.

**Finding status** (`pass` | `fail` | `unknown`) — per constraint. `pass` renders as
**"model pass"**, never "pass", because the model is not the law.

**Verdict** (`screening-pass` | `noncompliant` | `indeterminate` | `infeasible`) — per scheme
and per assessment.

The binding rule:

> While parcel boundary, zoning sub-area, road reserve, frontage, access, or omitted rule
> coverage is unverified, the assessment verdict is **`indeterminate`**. Arithmetic passing
> is not a verdict. `screening-pass` requires a versioned coverage manifest.

Release one ships with `zoneEvidence: 'unknown'`, so release one is permanently
`indeterminate`. That is the honest state, and the UI must read as confident about its
arithmetic and explicitly incomplete about its law — both at once. The surface that
demonstrates this is already in place: `.verdict-note` shows "Evidence incomplete" and the
Sources tab publishes the coverage boundary.

Failure states that must stay recoverable:

- Invalid geometry (self-crossing) — keep the user's edit, show the error, disable export, offer the plan view.
- No candidate fits — distinct from invalid, and says which input to relax.
- Malformed `localStorage` — fall back to the base study, never a blank screen.
- Missing WebGL or a failed 3D chunk — plan view and ledger stay fully usable.

## 5. Screen hierarchy

Three panes, fixed roles. The pane a number lives in tells the user how much to trust it.

- **Left — inputs.** Site boundary, development program, facing road, reference constraints. Everything the user controls, and only that.
- **Centre — consequence.** 3D envelope or plan, the candidate scheme strip, status, and errors. This pane never computes; it renders what the engine returned.
- **Right — accountability.** Assessment ledger, constraint checklist, floor ledger, assumptions, and sources.

Left causes, centre shows, right explains. A number that appears in two panes is the same
number from the same `Assessment`.

### What the 3D view must communicate

Four things, and it must not imply a fifth:

1. The envelope follows **this** boundary, not a generic box.
2. The proposal sits among **real** neighbours at real-ish heights.
3. The facing road is identifiable, because height and setback depend on it.
4. Existing context is context — estimated, grey, and not a claim about demolition.

It must not imply survey accuracy. Estimated heights and mapped widths are styled as
estimates and stated as such in the layer legend.

The canvas is decorative for assistive technology. Plan view, metrics ledger, findings,
and sources carry the full meaning for keyboard and screen-reader users. A user who never
sees the 3D view must still get the complete assessment.

### What Plan must communicate

Plan is the **authoritative editor**. Drawing, vertex dragging, boundary validity, the
buildable region after setbacks, and north. When 3D and plan disagree, plan is right.

### What Assessment must communicate

GFA first and largest, because that is the question. Then FAR against its limit, height,
coverage, open space, OSR. Then the checklist sorted failures-first. Then the per-floor
ledger whose total equals the headline GFA exactly.

### What Sources must communicate

For every input: who published it, when it was retrieved, its licence, and what it does
not cover. The coverage boundary is a first-class list, not a footnote.

## 6. Success metrics

- A first-time user reaches a number they can explain in under 60 seconds, without instruction.
- Any displayed number is traceable to a source record in two clicks.
- An input change is reflected in envelope, schemes, and ledger within 150 ms on an ordinary laptop.
- Exported JSON reproduces the on-screen ledger exactly, to 6 decimal places.
- No user can reach a state that reads as legal approval.

## 7. Acceptance criteria

Release one ships when all of these hold:

1. Draw an arbitrary boundary in Silom; envelope, schemes, and ledger update with no reload.
2. Floor-plate areas sum to the headline GFA, and to the export, within 1e-6.
3. At least two **genuinely distinct** candidate schemes where the plot allows, differing in massing and not only in storey count. Distinctness is measured by plane residual, defined in §9.
4. Real neighbouring buildings and roads render around the study.
5. FAR, OSR, setback, and height findings each cite a source and a limit.
6. Self-crossing geometry produces a visible error with export disabled, and reset recovers.
7. Works on a 390 px viewport with no horizontal scroll.
8. Full assessment available with the 3D layer disabled.
9. Verdict is `indeterminate` and the reason is stated on screen.
10. Typecheck, unit tests, e2e tests, and production build pass.

Criteria 1, 2, 4, 6, 7, 8, 9 and 10 hold today. **Criterion 3 is the open product gap**,
and criterion 5 depends on the evidence work in §9.

## 8. Non-goals for release one

Stated so they are not mistaken for omissions:

- Any district other than Silom/Bang Rak. Ari is an archived source fixture, not a selectable context.
- A verdict stronger than `indeterminate`.
- Legal road-reserve resolution from OSM width. OSM width is a cartographic estimate.
- Multiple simultaneous frontages and corner-plot frontage election.
- Plots with holes, and disconnected plot inputs. The engine's `Polygon2` can express holes and the buildable region can be disconnected; the **input** ring cannot. That asymmetry is deliberate and documented.
- Accounts, server persistence, collaboration, PostGIS.
- Draft plans, FAR incentives, bonus provisions.
- Automatic zoning resolution. A manually selected reference profile is not zone resolution.
- Parking, fire access, EIA, setback-by-opening, and detailed use permissions.

## 9. Prioritized backlog

**P0 — blocks the acceptance criteria**

1. **Two genuinely distinct schemes.** Candidates must differ in massing strategy — for example podium-plus-tower against a uniform extrusion — not in storey count alone. Criterion 3 is the one acceptance item still open.

   **Distinctness is plane residual, not footprint area.** For each level, residual is `area(clip(groundPlate, planeAt(level))) − plate.areaM2`, measured against the scheme's *own* ground plate. A uniform prism is by definition its ground plate clipped by the height plane, so it scores exactly 0 at any inset and any scale — which is what makes this immune to shrinking a mass purely to look different. A scheme is distinct when its summed residual exceeds 1 m², five times the millimetre bound the boolean snapping imposes.

   An earlier version of this item required the schemes to **differ in footprint area**. That was wrong and is withdrawn. A podium at maximum coverage shares its ground floor with the prism, so their footprints are equal by construction; the old test rejected the two most credible strategies and would have rewarded deliberately under-building instead. Measured: shipped schemes score 0.000 m², podium-tower 570 m², courtyard 230.7 m², street bar 3,956 m².

   A consequence worth stating: **the prism is the gross-floor-area maximum.** Every distinct massing is the prism minus area, so distinctness always costs floor area. The product must show that cost as a trade the user is making, never hide it, and no strategy may be parameterised by an area ratio — parameters are metres or floor counts only.
2. **Each legal finding cites a clause.** Every `Finding.sourceIds` entry must resolve to a source record with a page or clause reference. Validation: a test asserting no finding carries an unresolvable source id.

**P1 — product honesty and real friction**

3. **Facing-road selector is write-only.** `App.tsx:178` pins the `<select>` to `value="current"`, so the list never shows which segment is selected and re-picking the same road is a silent no-op. Replace with a control whose value is the chosen segment id. Validation: e2e selecting a road, then asserting the control reflects it after reload.
4. **Show the elected frontage in plan.** Height and setback depend on the facing road, and plan is the authoritative editor, yet the frontage is only visible in 3D. Users without the 3D view cannot see the input driving their height limit.
5. **Payload.** Measured: `index` 1,574 kB (282 kB gzip), `SceneView` 944 kB (250 kB gzip), worker 307 kB. The bundled Silom context is inside the main chunk. Move the context snapshot to a fetched, base-path-aware asset and keep 3D lazy. This is the first optimization target named in `docs/3D-STACK.md`, ahead of any renderer change.
6. **Measure the 150 ms claim.** §6 asserts a latency budget that is currently unmeasured. Instrument worker round-trip and context re-extrusion against the real dataset, and record the numbers.

**P2 — correctness and hygiene**

7. **Geometry regression set.** Rectangle, L, U, narrow neck, reversed winding, tiny plot, zero remaining floor budget, disconnected buildable region. The `ROADMAP` lists these; the engine has `geometry.test.ts` but the set is not complete.
8. **Stale `useMemo` dependency.** `App.tsx:98` reads `siteContext.sources` with only `[scenario.rules.sources]` declared. Benign today because the context is a module constant; it stops being benign the moment the context is fetched (item 5).
9. **`THREE.Clock` deprecation warning** on every page load, from a drei import. Console noise in a product that will be opened by a reviewer.

## 10. Owner decision set

Five decisions only the owner can make. Everything above is buildable without them;
none of them can be inferred from data, and a verified release is blocked until they exist.

1. **Parcel and zoning.** The exact study boundary and the authoritative zoning sub-area it falls in.
2. **Road.** Official or surveyed public-road reserve, frontage, access, and connectivity for the facing road.
3. **Hosting.** Root domain or project subpath, plus the exact ODbL attribution wording for the published artifact.
4. **Existing buildings inside a hypothetical boundary.** Retain as context, mark for removal, or choose a non-overlapping parcel. Release one retains them as context and says so.
5. **Holes and off-centre plots.** Whether these ship in the first verified release, or stay the documented non-goal in §8.
6. **Whether a courtyard counts as open space.** `openSpaceM2` is `plotArea − footprint`, so a courtyard block's internal court is credited as open space automatically. No source record supports that credit, and the zoning OSR and the land open-space ratio may treat an enclosed court differently. Until this is answered the courtyard strategy cannot ship, because it would silently improve a compliance number on an interpretation nobody has made.

Until 1 and 2 exist, the UI keeps labelling the study as an illustrative Silom screening
scenario and the verdict stays `indeterminate`. That is not a limitation to apologise for —
it is the product being accurate about what it knows.
